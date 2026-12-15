'use strict';

(function () {
  /**
   * A drop-in stand-in for AnalyserNode, fed by raw PCM instead of by an audio
   * graph.
   *
   * The loopback helper hands us float32 samples directly, and there is no
   * clean way to push those through Web Audio without an AudioWorklet. Since
   * everything downstream only ever calls getByteFrequencyData() and
   * getFloatTimeDomainData(), matching that surface keeps the rest of the
   * engine identical for both capture paths.
   *
   * Output is matched to AnalyserNode's documented behaviour: Blackman window,
   * magnitudes normalised by fftSize, exponential smoothing, then a linear map
   * from decibels onto 0..255.
   */

  class PcmAnalyser {
    constructor(fftSize = 4096) {
      this.fftSize = fftSize;
      this.frequencyBinCount = fftSize / 2;
      this.smoothingTimeConstant = 0.78;
      this.minDecibels = -92;
      this.maxDecibels = -16;

      // Ring buffer holding the most recent samples.
      this.ring = new Float32Array(fftSize * 2);
      this.writeIndex = 0;

      this.real = new Float32Array(fftSize);
      this.imag = new Float32Array(fftSize);
      this.smoothed = new Float32Array(this.frequencyBinCount);
      this.lastRead = 0;

      this.window = new Float32Array(fftSize);
      for (let i = 0; i < fftSize; i++) {
        // Blackman, the same window AnalyserNode applies.
        const t = i / (fftSize - 1);
        this.window[i] = 0.42 - 0.5 * Math.cos(2 * Math.PI * t) + 0.08 * Math.cos(4 * Math.PI * t);
      }

      this.reverse = buildBitReversal(fftSize);
      this.cos = new Float32Array(fftSize / 2);
      this.sin = new Float32Array(fftSize / 2);
      for (let i = 0; i < fftSize / 2; i++) {
        this.cos[i] = Math.cos((-2 * Math.PI * i) / fftSize);
        this.sin[i] = Math.sin((-2 * Math.PI * i) / fftSize);
      }
    }

    /** Append mono float32 samples. Older samples fall out of the ring. */
    push(samples) {
      const ring = this.ring;
      for (let i = 0; i < samples.length; i++) {
        ring[this.writeIndex] = samples[i];
        this.writeIndex = (this.writeIndex + 1) % ring.length;
      }
    }

    /** Most recent `out.length` samples, oldest first. */
    getFloatTimeDomainData(out) {
      const ring = this.ring;
      let read = (this.writeIndex - out.length + ring.length) % ring.length;
      for (let i = 0; i < out.length; i++) {
        out[i] = ring[read];
        read = read + 1 === ring.length ? 0 : read + 1;
      }
    }

    getByteFrequencyData(out) {
      const { fftSize, real, imag } = this;
      this.getFloatTimeDomainData(real);
      for (let i = 0; i < fftSize; i++) {
        real[i] *= this.window[i];
        imag[i] = 0;
      }
      transform(real, imag, this.reverse, this.cos, this.sin);

      // AnalyserNode applies its smoothing once per read, so the effective
      // time constant depends on how often we read it. Rescaling by the real
      // frame time keeps the response identical at any frame rate.
      const now = performance.now();
      const dt = this.lastRead ? Math.min(50, Math.max(4, now - this.lastRead)) : 16.667;
      this.lastRead = now;
      const base = Math.min(0.95, Math.max(0, this.smoothingTimeConstant));
      const tau = Math.pow(base, dt / 16.667);
      const range = this.maxDecibels - this.minDecibels;

      for (let i = 0; i < this.frequencyBinCount; i++) {
        const magnitude = Math.sqrt(real[i] * real[i] + imag[i] * imag[i]) / fftSize;
        this.smoothed[i] = tau * this.smoothed[i] + (1 - tau) * magnitude;

        const db = 20 * Math.log10(this.smoothed[i] || 1e-12);
        const scaled = Math.round((255 * (db - this.minDecibels)) / range);
        out[i] = scaled < 0 ? 0 : scaled > 255 ? 255 : scaled;
      }
    }
  }

  function buildBitReversal(size) {
    const bits = Math.log2(size) | 0;
    const table = new Uint16Array(size);
    for (let i = 0; i < size; i++) {
      let reversed = 0;
      for (let bit = 0; bit < bits; bit++) {
        reversed = (reversed << 1) | ((i >> bit) & 1);
      }
      table[i] = reversed;
    }
    return table;
  }

  /** In-place iterative radix-2 Cooley-Tukey FFT. */
  function transform(real, imag, reverse, cosTable, sinTable) {
    const n = real.length;

    for (let i = 0; i < n; i++) {
      const j = reverse[i];
      if (j > i) {
        let swap = real[i];
        real[i] = real[j];
        real[j] = swap;
        swap = imag[i];
        imag[i] = imag[j];
        imag[j] = swap;
      }
    }

    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tre = real[l] * cosTable[k] - imag[l] * sinTable[k];
          const tim = real[l] * sinTable[k] + imag[l] * cosTable[k];
          real[l] = real[j] - tre;
          imag[l] = imag[j] - tim;
          real[j] += tre;
          imag[j] += tim;
        }
      }
    }
  }

  window.PulsePcmAnalyser = { PcmAnalyser };
})();
