'use strict';

(function () {
  /**
   * Captures what the machine is playing and turns it into a small, stable
   * frame description the visualizers can draw from.
   *
   * Preferred source is WASAPI loopback: the main process answers
   * getDisplayMedia() with `audio: 'loopback'`, which taps the default output,
   * so anything playing shows up. Input devices (microphones, mix devices)
   * are only ever used when the user picks one explicitly.
   */

  const { PcmAnalyser } = window.PulsePcmAnalyser;

  const BAND_COUNT = 72;
  const MIN_HZ = 32;
  const MAX_HZ = 16000;

  // Energy below this counts as "nothing is playing".
  const SILENCE_LEVEL = 0.0025;
  const SILENCE_HOLD_MS = 1200;

  // Input devices that are really the output mix under another name.
  const MIX_DEVICE = /stereo mix|what u hear|wave out mix|loopback|cable output|voicemeeter out|vb-audio|line 1/i;

  class AudioEngine {
    constructor() {
      this.stream = null;
      this.context = null;
      this.analyser = null;
      this.node = null;
      this.sampleRate = 48000;
      this.detachPcm = null;
      this.detachPcmRestart = null;
      this.detachPcmEnd = null;

      this.freqData = null;
      this.timeData = null;
      this.bandEdges = null;

      this.bands = new Float32Array(BAND_COUNT);
      this.peaks = new Float32Array(BAND_COUNT);
      this.wave = new Float32Array(256);

      this.level = 0;
      this.bass = 0;
      this.mid = 0;
      this.treble = 0;
      this.beat = 0;

      // Automatic gain: quiet sources still fill the widget, loud ones do not clip.
      this.ceiling = 0.35;
      this.sensitivity = 1;

      this.bassHistory = new Float32Array(48);
      this.bassIndex = 0;
      this.lastBeatAt = 0;

      this.lastLoudAt = performance.now();
      this.lastUpdate = 0;
      this.status = { ok: false, kind: null, message: 'not started' };
    }

    get silent() {
      return performance.now() - this.lastLoudAt > SILENCE_HOLD_MS;
    }

    setSmoothing(value) {
      this.smoothing = Math.min(0.95, Math.max(0, value));
      if (this.analyser) this.analyser.smoothingTimeConstant = this.smoothing;
    }

    setSensitivity(value) {
      this.sensitivity = Math.min(3, Math.max(0.3, value));
    }

    /** Try each candidate in turn until one produces live audio. */
    async start(preference) {
      await this.stop();

      const chain = await resolveChain(preference);
      const failures = [];
      let opened = null;
      let lastError = '';

      for (const candidate of chain) {
        try {
          opened = { source: await candidate.open(), candidate };
          break;
        } catch (err) {
          failures.push(`${candidate.label}: ${err.name || err.message}`);
          lastError = err.message || '';
        }
      }

      if (!opened) {
        console.warn('[audio] every source failed —', failures.join('; '));
        // A single choice that failed says why (one app on an older Windows).
        this.status = { ok: false, kind: null, message: chain.length === 1 && lastError ? lastError : 'no audio source', failures };
        return this.status;
      }

      if (failures.length) console.warn('[audio] fell back —', failures.join('; '));

      if (opened.source.type === 'pcm') await this.attachPcm(opened.source);
      else await this.attachStream(opened.source.stream);

      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeData = new Float32Array(this.analyser.fftSize);
      this.bandEdges = buildLogBands(this.analyser.frequencyBinCount, this.sampleRate, BAND_COUNT);

      this.status = {
        ok: true,
        kind: opened.candidate.kind,
        message: opened.candidate.label,
        label: opened.candidate.label,
        failures,
      };
      return this.status;
    }

    /** Native loopback: PCM arrives over IPC, so we analyse it ourselves. */
    async attachPcm(source) {
      this.sampleRate = source.sampleRate;
      this.analyser = new PcmAnalyser(4096);

      this.detachPcm = window.pulse.onLoopbackData((chunk) => {
        // Chunks arrive as bytes; reinterpret them as the float32 they are.
        const copy = new Uint8Array(chunk).slice();
        this.analyser?.push?.(new Float32Array(copy.buffer, 0, copy.byteLength >> 2));
      });

      this.detachPcmRestart = window.pulse.onLoopbackStart((info) => {
        // The helper started again: on a new output device, or after it stopped.
        this.sampleRate = info.sampleRate;
        if (this.status && !this.status.ok) this.status = { ...this.status, ok: true, message: this.status.label || 'System audio' };
        this.bandEdges = buildLogBands(this.analyser.frequencyBinCount, this.sampleRate, BAND_COUNT);
      });

      this.detachPcmEnd = window.pulse.onLoopbackEnd(({ reason }) => {
        this.status = { ...this.status, ok: false, message: `capture stopped (${reason})` };
      });
    }

    /** Everything else is a MediaStream, analysed by Web Audio as usual. */
    async attachStream(stream) {
      this.stream = stream;
      this.context = new AudioContext({ latencyHint: 'interactive' });
      if (this.context.state === 'suspended') await this.context.resume();
      this.sampleRate = this.context.sampleRate;

      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 4096;
      this.analyser.smoothingTimeConstant = 0.78;
      this.analyser.minDecibels = -92;
      this.analyser.maxDecibels = -16;

      this.node = this.context.createMediaStreamSource(stream);
      this.node.connect(this.analyser);
      // Deliberately not connected to the destination: the widget must never
      // echo the audio it is visualizing.

      stream.getAudioTracks()[0].addEventListener('ended', () => {
        this.status = { ...this.status, ok: false, message: 'capture ended' };
      });
    }

    async stop() {
      this.detachPcm?.();
      this.detachPcmRestart?.();
      this.detachPcmEnd?.();
      this.detachPcm = null;
      this.detachPcmRestart = null;
      this.detachPcmEnd = null;
      window.pulse.closeLoopback();

      this.stream?.getTracks().forEach((track) => track.stop());
      this.stream = null;
      if (this.context) {
        try {
          await this.context.close();
        } catch {
          /* already closed */
        }
      }
      this.context = null;
      this.analyser = null;
      this.node = null;
    }

    /** Sample the analyser and update every derived value. Call once per frame. */
    update() {
      if (!this.analyser) return;

      // Every decay below is expressed per 60fps frame, so it has to be
      // rescaled by how long this frame actually took. Without this the
      // whole visualiser animates slower on a heavier canvas (the screen
      // saver) and faster on a high-refresh display.
      const now = performance.now();
      const dt = this.lastUpdate ? Math.min(50, Math.max(4, now - this.lastUpdate)) : 16.667;
      this.lastUpdate = now;
      const frameStep = dt / 16.667;

      this.analyser.getByteFrequencyData(this.freqData);
      this.analyser.getFloatTimeDomainData(this.timeData);

      // Downsample the waveform to a fixed width so drawing code is resolution
      // independent, keeping each window's extreme to preserve transients.
      const step = this.timeData.length / this.wave.length;
      for (let i = 0; i < this.wave.length; i++) {
        let extreme = 0;
        const start = Math.floor(i * step);
        const end = Math.floor((i + 1) * step);
        for (let j = start; j < end; j++) {
          if (Math.abs(this.timeData[j]) > Math.abs(extreme)) extreme = this.timeData[j];
        }
        this.wave[i] = extreme;
      }

      let sumSquares = 0;
      for (let i = 0; i < this.timeData.length; i++) sumSquares += this.timeData[i] * this.timeData[i];
      const rms = Math.sqrt(sumSquares / this.timeData.length);
      if (rms > SILENCE_LEVEL) this.lastLoudAt = performance.now();

      // Track a decaying ceiling so the display normalises to the current track.
      const frameMax = maxOf(this.freqData) / 255;
      this.ceiling = Math.max(frameMax, this.ceiling * Math.pow(0.995, frameStep));
      const gain = (1 / Math.max(0.12, this.ceiling)) * this.sensitivity;

      for (let i = 0; i < BAND_COUNT; i++) {
        const from = this.bandEdges[i];
        const to = this.bandEdges[i + 1];
        let peak = 0;
        let total = 0;
        for (let bin = from; bin < to; bin++) {
          const value = this.freqData[bin];
          if (value > peak) peak = value;
          total += value;
        }
        const count = Math.max(1, to - from);
        // Blending peak with mean keeps narrow tones visible without the whole
        // spectrum looking spiky.
        const raw = ((peak * 0.65 + (total / count) * 0.35) / 255) * gain;
        // A slight upward curve keeps quiet detail readable.
        const shaped = Math.min(1, Math.pow(Math.min(1.6, raw), 0.86));

        // Fast attack, slow release reads as musical rather than jittery.
        const release = Math.pow(0.86, frameStep);
        this.bands[i] = shaped > this.bands[i] ? shaped : this.bands[i] * release + shaped * (1 - release);
        this.peaks[i] = Math.max(this.bands[i], this.peaks[i] - 0.012 * frameStep);
      }

      this.bass = averageRange(this.bands, 0, 10);
      this.mid = averageRange(this.bands, 10, 38);
      this.treble = averageRange(this.bands, 38, BAND_COUNT);
      this.level = Math.min(1, rms * 6 * this.sensitivity);

      this.updateBeat(frameStep);
    }

    /** Flag a beat when low-end energy jumps well above its recent average. */
    updateBeat(frameStep) {
      const energy = this.bass;
      this.bassHistory[this.bassIndex] = energy;
      this.bassIndex = (this.bassIndex + 1) % this.bassHistory.length;

      let sum = 0;
      for (let i = 0; i < this.bassHistory.length; i++) sum += this.bassHistory[i];
      const average = sum / this.bassHistory.length;

      const now = performance.now();
      if (energy > average * 1.32 && energy > 0.16 && now - this.lastBeatAt > 140) {
        this.lastBeatAt = now;
        this.beat = 1;
      } else {
        this.beat = Math.max(0, this.beat - 0.055 * frameStep);
      }
    }
  }

  /* ---------------------------------------------------------------- sources */

  const nativeLoopbackCandidate = () => ({
    kind: 'loopback',
    label: 'System audio',
    open: async () => {
      const result = await window.pulse.openLoopback();
      if (!result.ok) throw new Error(result.error || 'helper unavailable');
      return { type: 'pcm', sampleRate: result.sampleRate };
    },
  });

  // Chromium's own tap, kept as a fallback for machines where the helper
  // cannot be built.
  const loopbackCandidate = () => ({
    kind: 'loopback',
    label: 'System audio',
    open: async () => {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      // Chromium ties the loopback audio to the display-capture session, so the
      // video track has to stay open — disabling it stops frames being produced.
      stream.getVideoTracks().forEach((track) => {
        track.enabled = false;
      });
      return { type: 'stream', stream };
    },
  });

  const deviceCandidate = (device, kind) => ({
    kind,
    label: cleanLabel(device.label) || 'Selected input',
    open: async () => ({
      type: 'stream',
      stream: await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: device.deviceId },
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      }),
    }),
  });

  const defaultMicCandidate = () => ({
    kind: 'microphone',
    label: 'Microphone',
    open: async () => ({
      type: 'stream',
      stream: await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      }),
    }),
  });

  /**
   * Build the ordered list of things to try for the requested preference.
   * `auto` is system audio only: the native helper, then Chromium's own tap.
   */
  async function resolveChain(preference) {
    const inputs = await listInputs();
    const mixes = inputs.filter((device) => MIX_DEVICE.test(device.label));

    if (preference === 'microphone') return [defaultMicCandidate()];

    // One app, or everything but one (the main process tells the helper
    // which). Nothing else is tried: falling back to the whole system would
    // bring back exactly the sound the user asked to leave out.
    const app = /^(app|except):(.+)$/.exec(preference || '');
    if (app) {
      const name = app[2].replace(/.exe$/i, '');
      return [{ ...nativeLoopbackCandidate(), label: app[1] === 'app' ? `Only ${name}` : `Everything except ${name}` }];
    }

    if (preference && preference.startsWith('device:')) {
      const id = preference.slice('device:'.length);
      const match = inputs.find((device) => device.deviceId === id);
      if (match) return [deviceCandidate(match, 'device'), defaultMicCandidate()];
    }

    // `loopback` is the strict option: system audio or the mix devices that
    // stand in for it, and nothing else.
    if (preference === 'loopback') {
      return [nativeLoopbackCandidate(), loopbackCandidate(), ...mixes.map((device) => deviceCandidate(device, 'mix'))];
    }

    // `auto` (the default) only ever reads what the machine is playing, and
    // never opens an input device of any kind, microphone or otherwise. If
    // system audio is unavailable the widget says so instead of quietly
    // listening to the room. Inputs are opt-in via the explicit choices above.
    return [nativeLoopbackCandidate(), loopbackCandidate()];
  }

  /**
   * Audio inputs. Chromium leaves `label` empty until capture has been granted
   * once in this session, so callers must cope with nameless devices rather
   * than inventing names for them.
   */
  async function listInputs() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === 'audioinput')
      .map((device) => ({ deviceId: device.deviceId, label: device.label || '' }));
  }

  /** Windows device names carry a trailing hardware id nobody needs to read. */
  function cleanLabel(label) {
    return label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim();
  }

  /* --------------------------------------------------------------- analysis */

  /**
   * Bin boundaries for logarithmically spaced bands. Linear FFT bins would give
   * almost the whole widget to frequencies nobody hears as pitch.
   */
  function buildLogBands(binCount, sampleRate, bands) {
    const nyquist = sampleRate / 2;
    const edges = new Uint16Array(bands + 1);
    for (let i = 0; i <= bands; i++) {
      const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, i / bands);
      edges[i] = Math.min(binCount - 1, Math.round((hz / nyquist) * binCount));
    }
    // Guarantee every band owns at least one bin, otherwise the low end is empty.
    for (let i = 1; i <= bands; i++) {
      if (edges[i] <= edges[i - 1]) edges[i] = edges[i - 1] + 1;
    }
    return edges;
  }

  function maxOf(array) {
    let max = 0;
    for (let i = 0; i < array.length; i++) if (array[i] > max) max = array[i];
    return max;
  }

  function averageRange(array, from, to) {
    let sum = 0;
    for (let i = from; i < to; i++) sum += array[i];
    return sum / Math.max(1, to - from);
  }

  window.PulseAudio = { AudioEngine, listInputs, cleanLabel, BAND_COUNT };
})();

