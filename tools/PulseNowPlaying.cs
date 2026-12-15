using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Windows.Media.Control;
using Windows.Storage.Streams;

[assembly: System.Reflection.AssemblyTitle("Weyv now-playing helper")]
[assembly: System.Reflection.AssemblyProduct("Weyv")]
[assembly: System.Reflection.AssemblyCompany("Weyv")]
[assembly: System.Reflection.AssemblyCopyright("Copyright (c) 2026 Weyv")]

// Now-playing helper for Weyv.
//
// Reads the System Media Transport Controls session — the same source the
// Windows volume flyout uses — so it reports whatever is playing, whether that
// is Spotify, a YouTube tab, VLC or anything else that registers a session.
//
// Writes one JSON object per line to stdout whenever the state changes.
// Album art is base64-encoded and only re-sent when the track itself changes,
// since it is by far the largest part of the payload.
//
// The playback position goes out on a line of its own,
// {"timeline":true,"position":ms,"duration":ms,"updated":unixMs}, so the
// lyrics can follow the song without the art being re-sent each time the
// player reports where it is. `position` was true at `updated`; readers add
// the time since then while the track is playing.
//
// Reads commands from stdin, one per line: play-pause, next, previous. They
// are run on the polling thread, because the session objects are thread-affine.

class PulseNowPlaying
{
    // How soon a new track, a seek or a pause is noticed. The lyrics follow
    // this, so it is kept short; a poll is a few small calls.
    const int PollMs = 500;
    const int SliceMs = 50;

    static readonly ConcurrentQueue<string> commands = new ConcurrentQueue<string>();

    static string lastPayload = "";
    static string lastTitle = "";
    static string lastArtist = "";
    static string lastAlbum = "";
    static string lastArt = "";
    static string lastTimeline = "";

    // How many polls after a track change the cover is read again (~10s).
    const int ArtRechecks = 20;
    static int artChecks = 0;

    static string Escape(string value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        StringBuilder sb = new StringBuilder(value.Length + 8);
        foreach (char c in value)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                    else sb.Append(c);
                    break;
            }
        }
        return sb.ToString();
    }

    /// <summary>Turn the session's thumbnail into a base64 data payload.</summary>
    static string ReadArt(GlobalSystemMediaTransportControlsSessionMediaProperties props)
    {
        if (props.Thumbnail == null) return "";
        try
        {
            using (IRandomAccessStreamWithContentType stream = props.Thumbnail.OpenReadAsync().Finish())
            {
                if (stream.Size == 0 || stream.Size > 6 * 1024 * 1024) return "";
                DataReader reader = new DataReader(stream.GetInputStreamAt(0));
                reader.LoadAsync((uint)stream.Size).Finish();
                byte[] bytes = new byte[stream.Size];
                reader.ReadBytes(bytes);

                string type = string.IsNullOrEmpty(stream.ContentType) ? "image/jpeg" : stream.ContentType;
                return "data:" + type + ";base64," + Convert.ToBase64String(bytes);
            }
        }
        catch
        {
            // Some sources advertise a thumbnail they cannot actually produce.
            return "";
        }
    }

    /// <summary>Prefer whatever is actually playing over whatever is merely current.</summary>
    static string preferred = "";
    static List<string> sourceIds = new List<string>();
    static Dictionary<string,string> icons=new Dictionary<string,string>();
    static string SourceIcon(string id){
        if(icons.ContainsKey(id))return icons[id];
        string name=FriendlyApp(id).Split('.')[0];
        if(id.IndexOf("spotify",StringComparison.OrdinalIgnoreCase)>=0)name="Spotify";
        try{
            foreach(var proc in Process.GetProcessesByName(name)){
                using(proc)
                using(var icon=System.Drawing.Icon.ExtractAssociatedIcon(proc.MainModule.FileName))
                using(var bmp=icon.ToBitmap())
                using(var buf=new MemoryStream()){
                    bmp.Save(buf,System.Drawing.Imaging.ImageFormat.Png);
                    return icons[id]="data:image/png;base64,"+Convert.ToBase64String(buf.ToArray());
                }
            }
        }catch{}
        return icons[id]="";
    }
    static int sourceCount=0;
    static string lastSources="";
    static void Sources(GlobalSystemMediaTransportControlsSessionManager manager, Stream output) {
        var names=new List<string>();
        sourceIds.Clear();
        foreach(var s in manager.GetSessions()){
            var id=s.SourceAppUserModelId;
            if(String.IsNullOrEmpty(id)||sourceIds.Contains(id))continue;
            sourceIds.Add(id);
            names.Add("{\"name\":\"" + Escape(FriendlyApp(id)) + "\",\"icon\":\""+SourceIcon(id)+"\"}");
        }
        var data="{\"sources\":["+String.Join(",",names)+"]}";
        if(data!=lastSources||sourceCount++%10==0)WriteLine(output,data);
        lastSources=data;
    }
    static GlobalSystemMediaTransportControlsSession PickSession(
        GlobalSystemMediaTransportControlsSessionManager manager)
    {
        if(preferred.Length>0){
            foreach(var s in manager.GetSessions())if(s.SourceAppUserModelId==preferred)return s;
            preferred="";
        }
        GlobalSystemMediaTransportControlsSession current = manager.GetCurrentSession();
        if (current != null)
        {
            GlobalSystemMediaTransportControlsSessionPlaybackInfo info = current.GetPlaybackInfo();
            if (info != null && info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
            {
                return current;
            }
        }

        foreach (GlobalSystemMediaTransportControlsSession session in manager.GetSessions())
        {
            GlobalSystemMediaTransportControlsSessionPlaybackInfo info = session.GetPlaybackInfo();
            if (info != null && info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
            {
                return session;
            }
        }
        return current;
    }

    /// <summary>Strip the packaged-app noise off an AppUserModelId.</summary>
    static string FriendlyApp(string appId)
    {
        if (string.IsNullOrEmpty(appId)) return "";
        int bang = appId.IndexOf('!');
        string name = bang >= 0 ? appId.Substring(bang + 1) : appId;
        if (name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
        {
            name = name.Substring(0, name.Length - 4);
        }
        return name;
    }

    static void WriteLine(Stream output, string payload)
    {
        byte[] line = Encoding.UTF8.GetBytes(payload + "\n");
        output.Write(line, 0, line.Length);
        output.Flush();
    }

    /// <summary>Where the player says it is, or "" when it doesn't say.</summary>
    static string ReadTimeline(GlobalSystemMediaTransportControlsSession session)
    {
        try
        {
            GlobalSystemMediaTransportControlsSessionTimelineProperties timeline = session.GetTimelineProperties();
            if (timeline == null) return "";
            long duration = (long)(timeline.EndTime - timeline.StartTime).TotalMilliseconds;
            if (duration <= 0) return "";
            long position = (long)(timeline.Position - timeline.StartTime).TotalMilliseconds;
            long updated = timeline.LastUpdatedTime.ToUnixTimeMilliseconds();
            return "{\"timeline\":true"
                + ",\"position\":" + position
                + ",\"duration\":" + duration
                + ",\"updated\":" + updated + "}";
        }
        catch
        {
            return "";
        }
    }

    /* ------------------------------------------------- Spotify window fallback
     *
     * Some Spotify installs never tell Windows what they're playing (the song
     * is missing from Windows' own media controls too), so the media session
     * has nothing. Spotify still puts the song in its window title, as
     * "Artist - Title" while playing and just "Spotify Premium" / "Spotify Free"
     * / "Spotify" while paused. That is read instead. It has no cover, album,
     * length or position: the widgets look the cover up by name and the lyrics
     * count from when the song changed.
     */

    delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

    // The song last read off Spotify's title, kept while it is paused.
    static string spotifyTitle = "";
    static string spotifyArtist = "";

    /// <summary>The title of Spotify's main window, or null when Spotify isn't running.</summary>
    static string SpotifyWindowTitle()
    {
        Process[] processes = Process.GetProcessesByName("Spotify");
        if (processes.Length == 0) return null;
        HashSet<uint> pids = new HashSet<uint>();
        foreach (Process process in processes)
        {
            pids.Add((uint)process.Id);
            process.Dispose();
        }
        string found = null;
        StringBuilder text = new StringBuilder(512);
        StringBuilder cls = new StringBuilder(128);
        EnumWindows(delegate (IntPtr hwnd, IntPtr lParam)
        {
            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            if (!pids.Contains(pid)) return true;
            cls.Length = 0;
            GetClassName(hwnd, cls, cls.Capacity);
            // Spotify's main window is a Chromium one; its helper windows aren't.
            if (!cls.ToString().StartsWith("Chrome_WidgetWin")) return true;
            text.Length = 0;
            GetWindowText(hwnd, text, text.Capacity);
            string title = text.ToString().Trim();
            if (title.Length == 0) return true;
            found = title;
            return false;
        }, IntPtr.Zero);
        return found ?? "";
    }

    /// <summary>
    /// The now-playing line for Spotify read off its window, or null when there is
    /// nothing to report that way.
    /// </summary>
    static string SpotifyFallback()
    {
        string title = SpotifyWindowTitle();
        if (title == null || title.Length == 0)
        {
            spotifyTitle = "";
            spotifyArtist = "";
            return null;
        }
        string status;
        int dash = title.IndexOf(" - ");
        if (dash > 0)
        {
            // Artist names rarely hold " - "; song titles often do ("Song - Remastered").
            spotifyArtist = title.Substring(0, dash).Trim();
            spotifyTitle = title.Substring(dash + 3).Trim();
            status = "Playing";
        }
        else if (title.StartsWith("Spotify", StringComparison.OrdinalIgnoreCase) && spotifyTitle.Length > 0)
        {
            status = "Paused";
        }
        else
        {
            // Nothing played yet this session, or an ad.
            return null;
        }
        return "{\"playing\":true"
            + ",\"title\":\"" + Escape(spotifyTitle) + "\""
            + ",\"artist\":\"" + Escape(spotifyArtist) + "\""
            + ",\"album\":\"\""
            + ",\"app\":\"Spotify\""
            + ",\"status\":\"" + status + "\""
            + ",\"art\":\"\""
            + ",\"source\":\"window\"}";
    }

    static bool IsPlaying(GlobalSystemMediaTransportControlsSession session)
    {
        if (session == null) return false;
        GlobalSystemMediaTransportControlsSessionPlaybackInfo info = session.GetPlaybackInfo();
        return info != null && info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
    }

    /// <summary>Whether Spotify is one of the media sessions, i.e. it does report itself.</summary>
    static bool SpotifyHasSession(GlobalSystemMediaTransportControlsSessionManager manager)
    {
        foreach (GlobalSystemMediaTransportControlsSession session in manager.GetSessions())
        {
            string id = session.SourceAppUserModelId ?? "";
            if (id.IndexOf("spotify", StringComparison.OrdinalIgnoreCase) >= 0) return true;
        }
        return false;
    }

    // Set by Poll when what's shown came off Spotify's window, so the buttons
    // go to Spotify as media keys instead of to a session.
    static bool usingWindow = false;

    // --spotify-window: always read Spotify's window, for testing the fallback
    // on a PC where Spotify does report itself.
    static bool forceWindow = false;

    static void Poll(GlobalSystemMediaTransportControlsSessionManager manager, Stream output)
    {
        string payload;
        string timeline = "";

        GlobalSystemMediaTransportControlsSession session = PickSession(manager);

        // Nothing is playing through the media sessions, and Spotify isn't one
        // of them: see whether it is playing anyway.
        usingWindow = false;
        if (forceWindow || (!IsPlaying(session) && !SpotifyHasSession(manager)))
        {
            string fromWindow = SpotifyFallback();
            if (forceWindow) Console.Error.WriteLine("spotify window: " + (SpotifyWindowTitle() ?? "(not running)"));
            if (preferred.Length==0 && fromWindow != null && (forceWindow || session == null || fromWindow.Contains("\"status\":\"Playing\"")))
            {
                usingWindow = true;
                lastTitle = "";
                lastArtist = "";
                lastAlbum = "";
                lastArt = "";
                if (fromWindow != lastPayload)
                {
                    lastPayload = fromWindow;
                    lastTimeline = "";
                    WriteLine(output, fromWindow);
                }
                return;
            }
        }

        if (session == null)
        {
            payload = "{\"playing\":false}";
            lastTitle = "";
            lastArtist = "";
            lastAlbum = "";
            lastArt = "";
        }
        else
        {
            GlobalSystemMediaTransportControlsSessionMediaProperties props =
                session.TryGetMediaPropertiesAsync().Finish();
            GlobalSystemMediaTransportControlsSessionPlaybackInfo info = session.GetPlaybackInfo();

            string title = props == null ? "" : (props.Title == null ? "" : props.Title);
            string artist = props == null ? "" : (props.Artist == null ? "" : props.Artist);
            string album = props == null ? "" : (props.AlbumTitle == null ? "" : props.AlbumTitle);
            string status = info == null ? "Unknown" : info.PlaybackStatus.ToString();
            string app = FriendlyApp(session.SourceAppUserModelId);

            if (title.Length == 0 && artist.Length == 0)
            {
                payload = "{\"playing\":false}";
                lastTitle = "";
                lastArtist = "";
                lastAlbum = "";
                lastArt = "";
            }
            else
            {
                bool sameTrack = title == lastTitle && artist == lastArtist && album == lastAlbum;
                // Some players (Apple Music for one) announce the track first
                // and attach its cover a moment later, so a track that has no
                // art yet is asked again on every poll until it has.
                //
                // The cover it has at that first moment can also still be the
                // previous track's, so for a few polls after a change the
                // cover is read again and replaced if it turns out different.
                if (!sameTrack)
                {
                    lastArt = props == null ? "" : ReadArt(props);
                    lastTitle = title;
                    lastArtist = artist;
                    lastAlbum = album;
                    artChecks = ArtRechecks;
                }
                else if (lastArt.Length == 0 || artChecks > 0)
                {
                    if (artChecks > 0) artChecks--;
                    string art = props == null ? "" : ReadArt(props);
                    // A cover that has been shown is never taken away again.
                    if (art.Length > 0) lastArt = art;
                }

                payload = "{\"playing\":true"
                    + ",\"title\":\"" + Escape(title) + "\""
                    + ",\"artist\":\"" + Escape(artist) + "\""
                    + ",\"album\":\"" + Escape(album) + "\""
                    + ",\"app\":\"" + Escape(app) + "\""
                    + ",\"status\":\"" + Escape(status) + "\""
                    + ",\"art\":\"" + lastArt + "\"}";
                timeline = ReadTimeline(session);
            }
        }

        if (payload != lastPayload)
        {
            lastPayload = payload;
            // A new track always gets its position too, even an unchanged one.
            lastTimeline = "";
            WriteLine(output, payload);
        }

        if (timeline.Length > 0 && timeline != lastTimeline)
        {
            lastTimeline = timeline;
            WriteLine(output, timeline);
        }
    }

    /// <summary>Queue stdin lines for the polling thread; stdin closing just ends the reader.</summary>
    static void ReadCommands()
    {
        try
        {
            string line;
            while ((line = Console.In.ReadLine()) != null)
            {
                line = line.Trim();
                if (line.Length > 0) commands.Enqueue(line);
            }
        }
        catch
        {
            // stdin gone: commands simply stop arriving.
        }
    }

    static void RunCommand(GlobalSystemMediaTransportControlsSessionManager manager, string command)
    {
        int index;
        if(command.StartsWith("source:")&&int.TryParse(command.Substring(7),out index)){
            preferred=index>=0&&index<sourceIds.Count?sourceIds[index]:"";
            return;
        }
        if (usingWindow)
        {
            // No session to ask: press the media key, which Spotify listens for itself.
            byte key = command == "play-pause" ? (byte)0xB3 : command == "next" ? (byte)0xB0 : command == "previous" ? (byte)0xB1 : (byte)0;
            if (key == 0) return;
            keybd_event(key, 0, 1, UIntPtr.Zero);      // KEYEVENTF_EXTENDEDKEY
            keybd_event(key, 0, 1 | 2, UIntPtr.Zero);  // ... | KEYEVENTF_KEYUP
            return;
        }
        GlobalSystemMediaTransportControlsSession session = PickSession(manager);
        if (session == null) return;
        long ms;
        if(command.StartsWith("seek:") && long.TryParse(command.Substring(5),out ms)){
            var t=session.GetTimelineProperties();
            if(ms>=0 && ms<=(t.EndTime-t.StartTime).TotalMilliseconds)
                session.TryChangePlaybackPositionAsync((t.StartTime+TimeSpan.FromMilliseconds(ms)).Ticks).Finish();
            return;
        }
        switch (command)
        {
            case "play-pause": session.TryTogglePlayPauseAsync().Finish(); break;
            case "next": session.TrySkipNextAsync().Finish(); break;
            case "previous": session.TrySkipPreviousAsync().Finish(); break;
            default: Console.Error.WriteLine("unknown command: " + command); break;
        }
    }

    static void Run()
    {
        Stream output = Console.OpenStandardOutput();
        GlobalSystemMediaTransportControlsSessionManager manager =
            GlobalSystemMediaTransportControlsSessionManager.RequestAsync().Finish();

        Console.Error.WriteLine("watching media sessions");

        Thread reader = new Thread(ReadCommands);
        reader.IsBackground = true;
        reader.Start();

        while (true)
        {
            try
            {
                string command;
                bool ran = false;
                while (commands.TryDequeue(out command))
                {
                    RunCommand(manager, command);
                    ran = true;
                }
                // Give the player a moment to act on it before reading back.
                if (ran) Thread.Sleep(150);
                Sources(manager,output);
                Poll(manager, output);
            }
            catch (IOException)
            {
                return; // stdout closed: the widget exited
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error.Message);
            }
            // Sleep in slices so a queued command runs right away.
            for (int waited = 0; waited < PollMs && commands.IsEmpty; waited += SliceMs)
            {
                Thread.Sleep(SliceMs);
            }
        }
    }

    [MTAThread]
    static int Main(string[] args)
    {
        forceWindow = Array.IndexOf(args, "--spotify-window") >= 0;
        try
        {
            Run();
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 2;
        }
    }
}

static class Waiter {
 public static T Finish<T>(this Windows.Foundation.IAsyncOperation<T> op){
 var task=new System.Threading.Tasks.TaskCompletionSource<T>();
 op.Completed=(o,status)=>{try{task.TrySetResult(o.GetResults());}catch(Exception e){task.TrySetException(e);}};
 return task.Task.GetAwaiter().GetResult();
 }}
