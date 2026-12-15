using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

[assembly: System.Reflection.AssemblyTitle("Weyv audio helper")]
[assembly: System.Reflection.AssemblyProduct("Weyv")]
[assembly: System.Reflection.AssemblyCompany("Weyv")]
[assembly: System.Reflection.AssemblyCopyright("Copyright (c) 2026 Weyv")]

// WASAPI loopback capture helper for Weyv.
//
// Chromium's own loopback tap refuses to start on some endpoints (notably
// multi-channel ones such as a 7.1 headset), so the widget captures the default
// render device itself. This process opens that device in loopback mode,
// downmixes to mono, and writes raw float32 samples to stdout.
//
// Modes:
//   (no arguments)        everything the default output device plays.
//   --include <app.exe>   only that app (and the processes it started).
//   --exclude <app.exe>   everything except that app, e.g. leave Discord out.
//   --list                print the apps that have audio sessions, as JSON.
//
// The two app modes use Windows' process loopback (Windows 10 build 20348 /
// Windows 11 and later). An app that is not running is waited for: the stream
// carries silence until it starts, and picks it up again after it restarts.
//
// Protocol: one ASCII header line "PULSE1 <sampleRate> <channels>\n", then a
// continuous stream of little-endian float32 mono samples.
//
// Exit codes: 0 normal, 2 could not start, 3 device invalidated (caller should
// respawn, the user probably switched output device), 4 this Windows cannot
// capture a single app.

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator
{
    [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
    [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr client);
    [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr client);
}

[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection
{
    [PreserveSig] int GetCount(out int count);
    [PreserveSig] int Item(int index, out IMMDevice device);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice
{
    [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams,
        [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore store);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    [PreserveSig] int GetState(out int state);
}

[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore
{
    [PreserveSig] int GetCount(out int count);
    [PreserveSig] int GetAt(int index, out PropertyKey key);
    [PreserveSig] int GetValue(ref PropertyKey key, out PropVariant value);
    [PreserveSig] int SetValue(ref PropertyKey key, ref PropVariant value);
    [PreserveSig] int Commit();
}

[StructLayout(LayoutKind.Sequential)]
struct PropertyKey
{
    public Guid FormatId;
    public int PropertyId;
}

[StructLayout(LayoutKind.Explicit)]
struct PropVariant
{
    [FieldOffset(0)] public short vt;
    [FieldOffset(8)] public IntPtr pointerValue;
}

[ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient
{
    [PreserveSig] int Initialize(int shareMode, int streamFlags, long bufferDuration, long periodicity,
        IntPtr format, IntPtr audioSessionGuid);
    [PreserveSig] int GetBufferSize(out uint frames);
    [PreserveSig] int GetStreamLatency(out long latency);
    [PreserveSig] int GetCurrentPadding(out uint frames);
    [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closestMatch);
    [PreserveSig] int GetMixFormat(out IntPtr format);
    [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
    [PreserveSig] int Start();
    [PreserveSig] int Stop();
    [PreserveSig] int Reset();
    [PreserveSig] int SetEventHandle(IntPtr handle);
    [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
}

[ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient
{
    [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out long position, out long qpcPosition);
    [PreserveSig] int ReleaseBuffer(uint frames);
    [PreserveSig] int GetNextPacketSize(out uint frames);
}

// Process loopback is activated asynchronously, through a virtual device.
[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceAsyncOperation
{
    [PreserveSig] int GetActivateResult(out int activateResult, [MarshalAs(UnmanagedType.IUnknown)] out object activatedInterface);
}

[ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceCompletionHandler
{
    [PreserveSig] int ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation);
}

// Windows insists the completion handler is agile.
[ComImport, Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAgileObject { }

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
class ActivationHandler : IActivateAudioInterfaceCompletionHandler, IAgileObject
{
    public readonly ManualResetEvent Done = new ManualResetEvent(false);
    public int Result = unchecked((int)0x80004005);
    public object Client;

    public int ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation)
    {
        try
        {
            int result;
            object iface;
            int hr = operation.GetActivateResult(out result, out iface);
            Result = hr != 0 ? hr : result;
            Client = iface;
        }
        catch (Exception error) { Result = Marshal.GetHRForException(error); }
        Done.Set();
        return 0;
    }
}

// Audio sessions, for listing which apps are making sound.
[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2
{
    [PreserveSig] int GetAudioSessionControl(IntPtr sessionGuid, int flags, out IntPtr control);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr sessionGuid, int flags, out IntPtr volume);
    [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
}

[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator
{
    [PreserveSig] int GetCount(out int count);
    [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
}

[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2
{
    // IAudioSessionControl
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr context);
    [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
    [PreserveSig] int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, IntPtr context);
    [PreserveSig] int GetGroupingParam(out Guid param);
    [PreserveSig] int SetGroupingParam(ref Guid param, IntPtr context);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr client);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr client);
    // IAudioSessionControl2
    [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    [PreserveSig] int GetProcessId(out int pid);
    [PreserveSig] int IsSystemSoundsSession();
    [PreserveSig] int SetDuckingPreference(bool optOut);
}

[StructLayout(LayoutKind.Sequential, Pack = 1)]
struct WaveFormatEx
{
    public short wFormatTag;
    public short nChannels;
    public int nSamplesPerSec;
    public int nAvgBytesPerSec;
    public short nBlockAlign;
    public short wBitsPerSample;
    public short cbSize;
}

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
struct ProcessEntry32
{
    public int dwSize;
    public int cntUsage;
    public int th32ProcessID;
    public IntPtr th32DefaultHeapID;
    public int th32ModuleID;
    public int cntThreads;
    public int th32ParentProcessID;
    public int pcPriClassBase;
    public int dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
}

class PulseLoopback
{
    const int RENDER = 0;
    const int CONSOLE = 0;
    const int SHARED = 0;
    const int LOOPBACK = 0x00020000;
    const int EVENTCALLBACK = 0x00040000;
    const int AUTOCONVERTPCM = unchecked((int)0x80000000);
    const int CLSCTX_ALL = 23;
    const uint BUFFER_SILENT = 0x2;
    const int DEVICE_INVALIDATED = unchecked((int)0x88890004);
    const int DEVICE_STATE_ACTIVE = 1;

    // Process loopback.
    const int ACTIVATION_PROCESS_LOOPBACK = 1;
    const int INCLUDE_TREE = 0;
    const int EXCLUDE_TREE = 1;
    const int APP_RATE = 48000;
    const int APP_CHANNELS = 2;

    static readonly Guid AudioClientId = new Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2");

    [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = true)]
    static extern int ActivateAudioInterfaceAsync(
        [MarshalAs(UnmanagedType.LPWStr)] string deviceInterfacePath,
        ref Guid riid,
        IntPtr activationParams,
        IActivateAudioInterfaceCompletionHandler completionHandler,
        out IActivateAudioInterfaceAsyncOperation operation);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr CreateToolhelp32Snapshot(int flags, int pid);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool Process32FirstW(IntPtr snapshot, ref ProcessEntry32 entry);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool Process32NextW(IntPtr snapshot, ref ProcessEntry32 entry);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(int access, bool inherit, int pid);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool QueryFullProcessImageNameW(IntPtr process, int flags, StringBuilder name, ref int size);

    static PropertyKey FriendlyName = new PropertyKey
    {
        FormatId = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"),
        PropertyId = 14
    };

    static string NameOf(IMMDevice device)
    {
        try
        {
            IPropertyStore store;
            if (device.OpenPropertyStore(0, out store) != 0) return "Default output";
            PropVariant value;
            if (store.GetValue(ref FriendlyName, out value) != 0) return "Default output";
            string name = Marshal.PtrToStringUni(value.pointerValue);
            return string.IsNullOrEmpty(name) ? "Default output" : name;
        }
        catch { return "Default output"; }
    }

    /// <summary>
    /// Fold one frame of interleaved samples down to mono. The LFE channel is
    /// attenuated rather than averaged in, otherwise bass-heavy 5.1/7.1 output
    /// drowns out everything else in the spectrum.
    /// </summary>
    static float Downmix(float[] frame, int offset, int channels)
    {
        if (channels == 1) return frame[offset];
        if (channels == 2) return (frame[offset] + frame[offset + 1]) * 0.5f;

        float sum = 0;
        float weight = 0;
        for (int c = 0; c < channels; c++)
        {
            // WAVE channel order puts LFE third for 5.1 and above.
            float w = (channels >= 6 && c == 3) ? 0.3f : 1f;
            sum += frame[offset + c] * w;
            weight += w;
        }
        return sum / weight;
    }

    [MTAThread]
    static int Main(string[] args)
    {
        if (args.Length >= 1 && args[0] == "--list") return ListApps();
        if (args.Length >= 2 && (args[0] == "--include" || args[0] == "--exclude"))
            return CaptureApp(args[1], args[0] == "--exclude");
        return CaptureSystem();
    }

    /* ------------------------------------------------------ the whole system */

    static int CaptureSystem()
    {
        Stream output = Console.OpenStandardOutput();
        IAudioClient client = null;

        try
        {
            IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());

            IMMDevice device;
            int hr = enumerator.GetDefaultAudioEndpoint(RENDER, CONSOLE, out device);
            if (hr != 0)
            {
                Console.Error.WriteLine("no default output device (0x" + hr.ToString("X8") + ")");
                return 2;
            }

            object clientObject;
            Guid clientId = AudioClientId;
            hr = device.Activate(ref clientId, CLSCTX_ALL, IntPtr.Zero, out clientObject);
            if (hr != 0)
            {
                Console.Error.WriteLine("activate failed (0x" + hr.ToString("X8") + ")");
                return 2;
            }
            client = (IAudioClient)clientObject;

            IntPtr formatPtr;
            hr = client.GetMixFormat(out formatPtr);
            if (hr != 0)
            {
                Console.Error.WriteLine("mix format failed (0x" + hr.ToString("X8") + ")");
                return 2;
            }
            WaveFormatEx format = (WaveFormatEx)Marshal.PtrToStructure(formatPtr, typeof(WaveFormatEx));

            if (format.wBitsPerSample != 32)
            {
                Console.Error.WriteLine("unsupported mix format: " + format.wBitsPerSample + "-bit");
                return 2;
            }

            // 1 second of buffer; we poll well faster than that.
            hr = client.Initialize(SHARED, LOOPBACK, 10000000, 0, formatPtr, IntPtr.Zero);
            if (hr != 0)
            {
                Console.Error.WriteLine("initialize failed (0x" + hr.ToString("X8") + ")");
                return 2;
            }

            object captureObject;
            Guid captureId = new Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317");
            hr = client.GetService(ref captureId, out captureObject);
            if (hr != 0)
            {
                Console.Error.WriteLine("capture service failed (0x" + hr.ToString("X8") + ")");
                return 2;
            }
            IAudioCaptureClient capture = (IAudioCaptureClient)captureObject;

            hr = client.Start();
            if (hr != 0)
            {
                Console.Error.WriteLine("start failed (0x" + hr.ToString("X8") + ")");
                return 2;
            }

            Console.Error.WriteLine("capturing " + NameOf(device) + " (" + format.nSamplesPerSec +
                " Hz, " + format.nChannels + " ch)");

            byte[] header = Encoding.ASCII.GetBytes(
                "PULSE1 " + format.nSamplesPerSec + " " + format.nChannels + "\n");
            output.Write(header, 0, header.Length);
            output.Flush();

            int channels = format.nChannels;
            float[] interleaved = new float[0];
            float[] mono = new float[0];
            byte[] monoBytes = new byte[0];

            // Some drivers keep the old stream alive after a default endpoint change.
            string initialId;
            bool trackEndpoint = device.GetId(out initialId) == 0;
            var endpointTimer = System.Diagnostics.Stopwatch.StartNew();
            while (true)
            {
                if (trackEndpoint && endpointTimer.ElapsedMilliseconds >= 750)
                {
                    endpointTimer.Restart();
                    IMMDevice current;
                    if (enumerator.GetDefaultAudioEndpoint(RENDER, CONSOLE, out current) == 0)
                    {
                        try
                        {
                            string currentId;
                            if (current.GetId(out currentId) == 0 &&
                                !String.Equals(initialId, currentId, StringComparison.OrdinalIgnoreCase))
                                return 3;
                        }
                        finally { Marshal.ReleaseComObject(current); }
                    }
                }
                uint packet;
                hr = capture.GetNextPacketSize(out packet);
                if (hr == DEVICE_INVALIDATED) return 3;
                if (hr != 0) return 2;

                if (packet == 0)
                {
                    Thread.Sleep(5);
                    continue;
                }

                IntPtr data;
                uint frames, flags;
                long position, qpc;
                hr = capture.GetBuffer(out data, out frames, out flags, out position, out qpc);
                if (hr == DEVICE_INVALIDATED) return 3;
                if (hr != 0) return 2;

                if (frames > 0)
                {
                    int count = (int)frames;
                    int samples = count * channels;
                    if (interleaved.Length < samples) interleaved = new float[samples];
                    if (mono.Length < count) mono = new float[count];
                    if (monoBytes.Length < count * 4) monoBytes = new byte[count * 4];

                    if ((flags & BUFFER_SILENT) != 0)
                    {
                        // Windows hands back a silent flag instead of zeroed
                        // memory; emit real zeros so the stream stays continuous.
                        Array.Clear(monoBytes, 0, count * 4);
                    }
                    else
                    {
                        Marshal.Copy(data, interleaved, 0, samples);
                        for (int f = 0; f < count; f++) mono[f] = Downmix(interleaved, f * channels, channels);
                        Buffer.BlockCopy(mono, 0, monoBytes, 0, count * 4);
                    }

                    output.Write(monoBytes, 0, count * 4);
                    output.Flush();
                }

                capture.ReleaseBuffer(frames);
            }
        }
        catch (IOException)
        {
            // stdout closed: the widget exited, so we should too.
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 2;
        }
        finally
        {
            if (client != null) { try { client.Stop(); } catch { } }
        }
    }

    /* --------------------------------------------------------------- one app */

    /// <summary>An open process-loopback stream.</summary>
    class AppStream
    {
        public IAudioClient Client;
        public IAudioCaptureClient Capture;
        public AutoResetEvent Ready;
        public bool Float;

        public void Close()
        {
            try { if (Client != null) Client.Stop(); } catch { }
            try { if (Capture != null) Marshal.ReleaseComObject(Capture); } catch { }
            try { if (Client != null) Marshal.ReleaseComObject(Client); } catch { }
            if (Ready != null) Ready.Dispose();
            Client = null;
            Capture = null;
        }
    }

    /// <summary>
    /// Activate process loopback for `pid`'s process tree, including or
    /// excluding it. Returns null with `error` set when Windows refuses.
    /// </summary>
    static AppStream OpenApp(int pid, bool exclude, out string error)
    {
        error = null;
        IntPtr blob = Marshal.AllocHGlobal(12);
        IntPtr variant = Marshal.AllocHGlobal(24);
        IntPtr format = IntPtr.Zero;
        try
        {
            // AUDIOCLIENT_ACTIVATION_PARAMS
            Marshal.WriteInt32(blob, 0, ACTIVATION_PROCESS_LOOPBACK);
            Marshal.WriteInt32(blob, 4, pid);
            Marshal.WriteInt32(blob, 8, exclude ? EXCLUDE_TREE : INCLUDE_TREE);

            // A PROPVARIANT holding it as a VT_BLOB.
            for (int i = 0; i < 24; i++) Marshal.WriteByte(variant, i, 0);
            Marshal.WriteInt16(variant, 0, 65);
            Marshal.WriteInt32(variant, 8, 12);
            Marshal.WriteIntPtr(variant, IntPtr.Size == 8 ? 16 : 12, blob);

            ActivationHandler handler = new ActivationHandler();
            IActivateAudioInterfaceAsyncOperation operation;
            Guid iid = AudioClientId;
            int hr = ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref iid, variant, handler, out operation);
            if (hr != 0) { error = "activate failed (0x" + hr.ToString("X8") + ")"; return null; }
            if (!handler.Done.WaitOne(5000)) { error = "activate timed out"; return null; }
            if (handler.Result != 0 || handler.Client == null)
            {
                error = "activate failed (0x" + handler.Result.ToString("X8") + ")";
                return null;
            }

            IAudioClient client = (IAudioClient)handler.Client;

            // Process loopback has no mix format of its own: ask for one. Float
            // first, then the 16-bit PCM every version takes.
            bool[] floats = { true, false };
            int initHr = 0;
            bool isFloat = false;
            format = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WaveFormatEx)));
            foreach (bool asFloat in floats)
            {
                short bits = (short)(asFloat ? 32 : 16);
                WaveFormatEx wave = new WaveFormatEx
                {
                    wFormatTag = (short)(asFloat ? 3 : 1),
                    nChannels = APP_CHANNELS,
                    nSamplesPerSec = APP_RATE,
                    wBitsPerSample = bits,
                    nBlockAlign = (short)(APP_CHANNELS * bits / 8),
                    nAvgBytesPerSec = APP_RATE * APP_CHANNELS * bits / 8,
                    cbSize = 0
                };
                Marshal.StructureToPtr(wave, format, false);
                initHr = client.Initialize(SHARED, LOOPBACK | EVENTCALLBACK | AUTOCONVERTPCM, 2000000, 0, format, IntPtr.Zero);
                if (initHr == 0) { isFloat = asFloat; break; }
            }
            if (initHr != 0)
            {
                Marshal.ReleaseComObject(client);
                error = "initialize failed (0x" + initHr.ToString("X8") + ")";
                return null;
            }

            AutoResetEvent ready = new AutoResetEvent(false);
            hr = client.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle());
            if (hr != 0) { error = "event failed (0x" + hr.ToString("X8") + ")"; Marshal.ReleaseComObject(client); return null; }

            object captureObject;
            Guid captureId = new Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317");
            hr = client.GetService(ref captureId, out captureObject);
            if (hr != 0) { error = "capture service failed (0x" + hr.ToString("X8") + ")"; Marshal.ReleaseComObject(client); return null; }

            hr = client.Start();
            if (hr != 0) { error = "start failed (0x" + hr.ToString("X8") + ")"; Marshal.ReleaseComObject(client); return null; }

            return new AppStream { Client = client, Capture = (IAudioCaptureClient)captureObject, Ready = ready, Float = isFloat };
        }
        catch (Exception e)
        {
            error = e.Message;
            return null;
        }
        finally
        {
            Marshal.FreeHGlobal(blob);
            Marshal.FreeHGlobal(variant);
            if (format != IntPtr.Zero) Marshal.FreeHGlobal(format);
        }
    }

    static int CaptureApp(string exe, bool exclude)
    {
        Stream output = Console.OpenStandardOutput();
        int self = Process.GetCurrentProcess().Id;

        // Make sure this Windows can do it at all before promising a stream:
        // leaving out our own (silent) process is the cheapest test.
        string error;
        AppStream stream = OpenApp(self, true, out error);
        if (stream == null)
        {
            Console.Error.WriteLine("this version of Windows can't listen to a single app (" + error + ")");
            return 4;
        }
        int current = self;
        if (!exclude) { stream.Close(); stream = null; current = 0; }

        byte[] header = Encoding.ASCII.GetBytes("PULSE1 " + APP_RATE + " " + APP_CHANNELS + "\n");
        float[] interleaved = new float[0];
        short[] pcm = new short[0];
        float[] mono = new float[0];
        byte[] bytes = new byte[0];
        byte[] silence = new byte[APP_RATE / 10 * 4];

        Stopwatch clock = Stopwatch.StartNew();
        long emitted = 0;
        long nextCheck = 0;
        string lastSaid = null;

        try
        {
            output.Write(header, 0, header.Length);
            output.Flush();

            while (true)
            {
                // Every couple of seconds: is the app (still) there, under the same process?
                if (clock.ElapsedMilliseconds >= nextCheck)
                {
                    nextCheck = clock.ElapsedMilliseconds + 2000;
                    int found = FindApp(exe);
                    int want = found != 0 ? found : (exclude ? self : 0);
                    if (want != current)
                    {
                        if (stream != null) { stream.Close(); stream = null; }
                        current = want;
                        if (want != 0)
                        {
                            stream = OpenApp(want, exclude, out error);
                            if (stream == null)
                            {
                                Console.Error.WriteLine("could not open " + exe + ": " + error);
                                current = -1; // try again at the next check
                            }
                        }
                    }
                    string say = found != 0
                        ? (exclude ? "everything except " : "listening to ") + exe + " (" + found + ")"
                        : (exclude ? "everything (" + exe + " isn't running)" : "waiting for " + exe);
                    if (say != lastSaid) { Console.Error.WriteLine(say); lastSaid = say; }
                }

                if (stream != null)
                {
                    stream.Ready.WaitOne(15);
                    while (true)
                    {
                        uint packet;
                        int hr = stream.Capture.GetNextPacketSize(out packet);
                        if (hr != 0) { stream.Close(); stream = null; current = -1; nextCheck = clock.ElapsedMilliseconds + 500; break; }
                        if (packet == 0) break;

                        IntPtr data;
                        uint frames, flags;
                        long position, qpc;
                        hr = stream.Capture.GetBuffer(out data, out frames, out flags, out position, out qpc);
                        if (hr != 0) { stream.Close(); stream = null; current = -1; nextCheck = clock.ElapsedMilliseconds + 500; break; }

                        int count = (int)frames;
                        if (count > 0)
                        {
                            int samples = count * APP_CHANNELS;
                            if (mono.Length < count) mono = new float[count];
                            if (bytes.Length < count * 4) bytes = new byte[count * 4];
                            if ((flags & BUFFER_SILENT) != 0)
                            {
                                Array.Clear(mono, 0, count);
                            }
                            else if (stream.Float)
                            {
                                if (interleaved.Length < samples) interleaved = new float[samples];
                                Marshal.Copy(data, interleaved, 0, samples);
                                for (int f = 0; f < count; f++) mono[f] = (interleaved[f * 2] + interleaved[f * 2 + 1]) * 0.5f;
                            }
                            else
                            {
                                if (pcm.Length < samples) pcm = new short[samples];
                                Marshal.Copy(data, pcm, 0, samples);
                                for (int f = 0; f < count; f++) mono[f] = (pcm[f * 2] + pcm[f * 2 + 1]) / 65536f;
                            }
                            Buffer.BlockCopy(mono, 0, bytes, 0, count * 4);
                            output.Write(bytes, 0, count * 4);
                            emitted += count;
                        }
                        stream.Capture.ReleaseBuffer(frames);
                    }
                }
                else
                {
                    Thread.Sleep(15);
                }

                // A quiet app sends nothing at all: keep the stream going with
                // silence so the visualizers fall still instead of freezing.
                long due = clock.ElapsedMilliseconds * APP_RATE / 1000;
                if (due - emitted > APP_RATE / 10)
                {
                    int gap = (int)Math.Min(due - emitted - APP_RATE / 20, silence.Length / 4);
                    output.Write(silence, 0, gap * 4);
                    emitted += gap;
                }
                // Never fall far behind or run far ahead of the clock.
                if (emitted - due > APP_RATE / 2) emitted = due;
                output.Flush();
            }
        }
        catch (IOException)
        {
            return 0;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine(e.Message);
            return 2;
        }
        finally
        {
            if (stream != null) stream.Close();
        }
    }

    /* ---------------------------------------------------------- processes */

    class ProcessInfo { public int Pid; public int Parent; public string Exe; }

    static Dictionary<int, ProcessInfo> Snapshot()
    {
        Dictionary<int, ProcessInfo> all = new Dictionary<int, ProcessInfo>();
        IntPtr snap = CreateToolhelp32Snapshot(2, 0);
        if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return all;
        try
        {
            ProcessEntry32 entry = new ProcessEntry32();
            entry.dwSize = Marshal.SizeOf(typeof(ProcessEntry32));
            if (!Process32FirstW(snap, ref entry)) return all;
            do
            {
                all[entry.th32ProcessID] = new ProcessInfo { Pid = entry.th32ProcessID, Parent = entry.th32ParentProcessID, Exe = entry.szExeFile };
            } while (Process32NextW(snap, ref entry));
        }
        finally { CloseHandle(snap); }
        return all;
    }

    /// <summary>Walk up while the parent is the same program: Chrome, Spotify and Discord all play from a child.</summary>
    static int RootOf(int pid, Dictionary<int, ProcessInfo> all)
    {
        ProcessInfo info;
        if (!all.TryGetValue(pid, out info)) return pid;
        for (int guard = 0; guard < 64; guard++)
        {
            ProcessInfo parent;
            if (!all.TryGetValue(info.Parent, out parent) || info.Parent == info.Pid) break;
            if (!string.Equals(parent.Exe, info.Exe, StringComparison.OrdinalIgnoreCase)) break;
            info = parent;
        }
        return info.Pid;
    }

    /// <summary>The process whose tree to capture for `exe`, or 0 when it isn't running.</summary>
    static int FindApp(string exe)
    {
        Dictionary<int, ProcessInfo> all = Snapshot();
        // Prefer the copy that has an audio session, in case there are several.
        foreach (int pid in SessionPids(false))
        {
            ProcessInfo info;
            if (all.TryGetValue(pid, out info) && string.Equals(info.Exe, exe, StringComparison.OrdinalIgnoreCase))
                return RootOf(pid, all);
        }
        foreach (ProcessInfo info in all.Values)
        {
            if (string.Equals(info.Exe, exe, StringComparison.OrdinalIgnoreCase)) return RootOf(info.Pid, all);
        }
        return 0;
    }

    /// <summary>Every process with an audio session on an active output; `playingOnly` keeps those sounding now.</summary>
    static List<int> SessionPids(bool playingOnly)
    {
        List<int> pids = new List<int>();
        foreach (KeyValuePair<int, bool> pair in Sessions())
            if (!playingOnly || pair.Value) pids.Add(pair.Key);
        return pids;
    }

    static readonly bool Debug = Environment.GetEnvironmentVariable("WEYV_DEBUG") == "1";

    /// <summary>pid → whether its session is playing right now.</summary>
    static Dictionary<int, bool> Sessions()
    {
        Dictionary<int, bool> found = new Dictionary<int, bool>();
        try
        {
            IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
            IMMDeviceCollection devices;
            if (enumerator.EnumAudioEndpoints(RENDER, DEVICE_STATE_ACTIVE, out devices) != 0) return found;
            int count;
            devices.GetCount(out count);
            Guid managerId = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
            for (int d = 0; d < count; d++)
            {
                IMMDevice device;
                if (devices.Item(d, out device) != 0) continue;
                object managerObject;
                if (device.Activate(ref managerId, CLSCTX_ALL, IntPtr.Zero, out managerObject) != 0) continue;
                IAudioSessionEnumerator sessions;
                if (((IAudioSessionManager2)managerObject).GetSessionEnumerator(out sessions) != 0) continue;
                int sessionCount;
                sessions.GetCount(out sessionCount);
                if (Debug) Console.Error.WriteLine("device " + d + " of " + count + ": " + sessionCount + " sessions");
                for (int s = 0; s < sessionCount; s++)
                {
                    // One session that won't answer mustn't lose every one after it.
                    try
                    {
                        object sessionObject;
                        if (sessions.GetSession(s, out sessionObject) != 0) continue;
                        IAudioSessionControl2 control = sessionObject as IAudioSessionControl2;
                        if (control == null) continue;
                        if (control.IsSystemSoundsSession() == 0) continue;
                        int pid, state;
                        int got = control.GetProcessId(out pid);
                        if (Debug) Console.Error.WriteLine("device " + d + " session " + s + " pid=" + pid + " hr=0x" + got.ToString("X8"));
                        // AUDCLNT_S_NO_SINGLE_PROCESS still names the session's first process.
                        if ((got != 0 && got != 0x08890010) || pid == 0) continue;
                        control.GetState(out state);
                        bool playing = state == 1;
                        bool known;
                        found[pid] = found.TryGetValue(pid, out known) ? known || playing : playing;
                    }
                    catch (Exception error)
                    {
                        if (Debug) Console.Error.WriteLine("device " + d + " session " + s + ": " + error.Message);
                    }
                }
            }
        }
        catch { }
        return found;
    }

    static string ImagePath(int pid)
    {
        IntPtr process = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if (process == IntPtr.Zero) return null;
        try
        {
            StringBuilder name = new StringBuilder(1024);
            int size = name.Capacity;
            return QueryFullProcessImageNameW(process, 0, name, ref size) ? name.ToString() : null;
        }
        finally { CloseHandle(process); }
    }

    static string Json(string value)
    {
        StringBuilder text = new StringBuilder("\"");
        foreach (char c in value ?? "")
        {
            if (c == '"' || c == '\\') text.Append('\\').Append(c);
            else if (c < 0x20) text.Append("\\u").Append(((int)c).ToString("x4"));
            else text.Append(c);
        }
        return text.Append('"').ToString();
    }

    /// <summary>The apps with audio sessions, one entry per program, as a JSON array.</summary>
    static int ListApps()
    {
        Dictionary<int, ProcessInfo> all = Snapshot();
        Dictionary<string, bool> playing = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        Dictionary<string, int> pidOf = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        int self = Process.GetCurrentProcess().Id;
        foreach (KeyValuePair<int, bool> pair in Sessions())
        {
            ProcessInfo info;
            if (pair.Key == self || !all.TryGetValue(pair.Key, out info) || string.IsNullOrEmpty(info.Exe)) continue;
            // Weyv's own helpers open sessions of their own; they are not apps to pick.
            if (info.Exe.StartsWith("pulse-", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(info.Exe, "Weyv.exe", StringComparison.OrdinalIgnoreCase)) continue;
            bool was;
            playing[info.Exe] = playing.TryGetValue(info.Exe, out was) ? was || pair.Value : pair.Value;
            if (!pidOf.ContainsKey(info.Exe)) pidOf[info.Exe] = RootOf(pair.Key, all);
        }

        StringBuilder json = new StringBuilder("[");
        bool first = true;
        foreach (KeyValuePair<string, bool> pair in playing)
        {
            string exe = pair.Key;
            string name = Path.GetFileNameWithoutExtension(exe);
            string icon = "";
            string image = ImagePath(pidOf[exe]);
            if (image != null)
            {
                try
                {
                    string described = FileVersionInfo.GetVersionInfo(image).FileDescription;
                    if (!string.IsNullOrEmpty(described) && described.Trim().Length > 1) name = described.Trim();
                }
                catch { }
                try
                {
                    using (System.Drawing.Icon found = System.Drawing.Icon.ExtractAssociatedIcon(image))
                    using (System.Drawing.Bitmap bitmap = found.ToBitmap())
                    using (MemoryStream png = new MemoryStream())
                    {
                        bitmap.Save(png, System.Drawing.Imaging.ImageFormat.Png);
                        icon = "data:image/png;base64," + Convert.ToBase64String(png.ToArray());
                    }
                }
                catch { }
            }
            if (!first) json.Append(',');
            first = false;
            json.Append("{\"exe\":").Append(Json(exe))
                .Append(",\"name\":").Append(Json(name))
                .Append(",\"playing\":").Append(pair.Value ? "true" : "false")
                .Append(",\"icon\":").Append(Json(icon))
                .Append('}');
        }
        json.Append(']');
        Console.Out.Write(json.ToString());
        return 0;
    }
}
