/* Reads text aloud with the voices that are installed in Windows. The sound comes back as a WAV file in memory.
   It uses the speech interface that Windows offers to scripts, so nothing has to be added to the app for it. */
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Threading;

namespace VideoPro {
    static class Speaker {
        /* the newer voices first. Windows lists them apart from the older ones, but both speak through the same interface */
        static readonly string[] Places = { @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech_OneCore\Voices", @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech\Voices" };
        const int Rate = 22050, Kind = 22, Async = 1, Purge = 2, Plain = 16;               // Kind: 22 kHz, 16 bit, one channel
        static object New(string id) { Type t = Type.GetTypeFromProgID(id); if (t == null) throw new InvalidOperationException("This Windows can’t read text aloud."); return Activator.CreateInstance(t); }

        public static object Voices() {
            ArrayList all = new ArrayList(); HashSet<string> seen = new HashSet<string>();
            foreach (string place in Places) try {
                dynamic shelf = New("SAPI.SpObjectTokenCategory"); shelf.SetId(place, false); dynamic list = shelf.EnumerateTokens("", "");
                for (int i = 0; i < list.Count; i++) {
                    dynamic one = list.Item(i); string id = one.Id, name = one.GetDescription(0), tag = ""; int dash = name.IndexOf(" - "); if (dash > 0) name = name.Substring(0, dash); name = name.Replace("Microsoft ", "").Replace(" Desktop", "").Trim();
                    try { tag = CultureInfo.GetCultureInfo(int.Parse(((string)one.GetAttribute("Language")).Split(';')[0], NumberStyles.HexNumber)).Name; } catch (Exception) { /* a voice that doesn't say */ }
                    if (seen.Add(name + tag)) all.Add(new Dictionary<string, object> { { "id", id }, { "name", name }, { "lang", tag } });
                }
            } catch (Exception e) { Log.Write("voices in " + place + ": " + e.Message); }
            return all;
        }
        /* speed: 1 is normal. stop is asked again and again while it speaks; null comes back when it says so */
        public static byte[] Say(string text, string voice, double speed, Func<bool> stop) {
            dynamic v = New("SAPI.SpVoice"), who = New("SAPI.SpObjectToken"), form = New("SAPI.SpAudioFormat"), sound = New("SAPI.SpMemoryStream");
            who.SetId(voice, "", false); v.Voice = who; form.Type = Kind; sound.Format = form; v.AudioOutputStream = sound; v.Volume = 100; v.Rate = Math.Max(-10, Math.Min(10, (int)Math.Round(10 * Math.Log(Math.Max(0.2, speed)) / Math.Log(3))));
            v.Speak(text, Async | Plain); while (!(bool)v.WaitUntilDone(80)) if (stop()) { v.Speak("", Async | Purge | Plain); return null; }
            byte[] d = (byte[])sound.GetData(); if (d == null || d.Length < Rate / 5) throw new InvalidOperationException("This voice can’t say that. Try another voice.");
            using (MemoryStream m = new MemoryStream(d.Length + 44)) using (BinaryWriter w = new BinaryWriter(m)) {
                w.Write(0x46464952); w.Write(d.Length + 36); w.Write(0x45564157); w.Write(0x20746d66); w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(Rate); w.Write(Rate * 2); w.Write((short)2); w.Write((short)16); w.Write(0x61746164); w.Write(d.Length); w.Write(d); w.Flush(); return m.ToArray();
            }
        }
        /* One job after the other, away from the window. The threads are of the shared kind on purpose: speech objects made on a thread
           with an apartment of its own would die with it, while .NET still remembers them for the next call. */
        static readonly object Turn = new object();
        public static void Run(Func<object> job, Action<object, Exception> done) {
            Thread t = new Thread(delegate() { object r = null; Exception bad = null; try { lock (Turn) r = job(); } catch (Exception e) { bad = e; } done(r, bad); }) { IsBackground = true, Name = "Speaker" }; t.SetApartmentState(ApartmentState.MTA); t.Start();
        }
    }
}
