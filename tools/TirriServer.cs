// TirriServer — tiny loopback-only static file server for Tirri Madness.
// Usage: TirriServer.exe <port> <web-root>
// Binds 127.0.0.1 only (no admin rights, no firewall prompt) and serves the
// game folder with correct MIME types, HEAD and single-range support.
// Compiled with the built-in .NET Framework csc.exe (C# 5 compatible).

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace TirriMadness
{
    public static class Program
    {
        private static string _root;
        private static volatile bool _stopRequested;
        private static readonly Encoding HeaderEncoding = Encoding.ASCII;

        private static readonly Dictionary<string, string> MimeTypes =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                { ".html", "text/html; charset=utf-8" },
                { ".htm", "text/html; charset=utf-8" },
                { ".css", "text/css; charset=utf-8" },
                { ".js", "text/javascript; charset=utf-8" },
                { ".mjs", "text/javascript; charset=utf-8" },
                { ".json", "application/json; charset=utf-8" },
                { ".map", "application/json; charset=utf-8" },
                { ".txt", "text/plain; charset=utf-8" },
                { ".svg", "image/svg+xml" },
                { ".png", "image/png" },
                { ".jpg", "image/jpeg" },
                { ".jpeg", "image/jpeg" },
                { ".gif", "image/gif" },
                { ".webp", "image/webp" },
                { ".ico", "image/x-icon" },
                { ".mp3", "audio/mpeg" },
                { ".ogg", "audio/ogg" },
                { ".wav", "audio/wav" },
                { ".woff", "font/woff" },
                { ".woff2", "font/woff2" },
                { ".wasm", "application/wasm" },
            };

        private static int Main(string[] args)
        {
            if (args.Length < 2)
            {
                Console.Error.WriteLine("Usage: TirriServer.exe <port> <web-root>");
                return 2;
            }

            int port;
            if (!int.TryParse(args[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out port))
            {
                Console.Error.WriteLine("Invalid port: " + args[0]);
                return 2;
            }

            int result = Run(port, args[1]);
            if (result != 0)
            {
                Console.Error.WriteLine("TirriServer could not serve " + args[1] + " on 127.0.0.1:" + args[0]);
            }
            return result;
        }

        /// <summary>Ask a Run() loop in this process to stop (used when hosted in PowerShell).</summary>
        public static void RequestStop()
        {
            _stopRequested = true;
        }

        /// <summary>Serve a folder on 127.0.0.1:port until RequestStop() or process exit. Returns 0 on success.</summary>
        public static int Run(int port, string webRoot)
        {
            if (port < 1 || port > 65535)
            {
                Console.Error.WriteLine("Invalid port: " + port);
                return 2;
            }

            string root;
            try
            {
                root = Path.GetFullPath(webRoot);
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("Invalid web root: " + ex.Message);
                return 2;
            }
            if (!Directory.Exists(root))
            {
                Console.Error.WriteLine("Web root not found: " + root);
                return 2;
            }
            _root = root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            _stopRequested = false;

            TcpListener listener;
            try
            {
                listener = new TcpListener(IPAddress.Loopback, port);
                listener.Start(128);
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("Could not listen on 127.0.0.1:" + port + " — " + ex.Message);
                return 1;
            }

            try
            {
                while (!_stopRequested)
                {
                    try
                    {
                        if (!listener.Pending())
                        {
                            Thread.Sleep(20);
                            continue;
                        }
                        TcpClient client = listener.AcceptTcpClient();
                        ThreadPool.QueueUserWorkItem(HandleClient, client);
                    }
                    catch (SocketException)
                    {
                        // Transient accept error: keep serving.
                    }
                    catch (ObjectDisposedException)
                    {
                        break;
                    }
                }
            }
            finally
            {
                try { listener.Stop(); } catch { }
            }
            return 0;
        }

        private static void HandleClient(object state)
        {
            TcpClient client = (TcpClient)state;
            try
            {
                client.NoDelay = true;
                client.ReceiveTimeout = 10000;
                client.SendTimeout = 10000;
                using (client)
                using (NetworkStream stream = client.GetStream())
                {
                    string header = ReadHeaders(stream);
                    if (header == null) return;

                    string[] lines = header.Split(new[] { "\r\n" }, StringSplitOptions.None);
                    if (lines.Length == 0 || lines[0].Length == 0) return;

                    string[] parts = lines[0].Split(' ');
                    if (parts.Length < 3)
                    {
                        SendText(stream, false, 400, "Bad Request", "Bad request.");
                        return;
                    }

                    string method = parts[0].ToUpperInvariant();
                    string target = parts[1];
                    if (method != "GET" && method != "HEAD")
                    {
                        SendText(stream, false, 405, "Method Not Allowed", "Only GET and HEAD are supported.");
                        return;
                    }

                    string rangeHeader = null;
                    for (int i = 1; i < lines.Length; i++)
                    {
                        if (lines[i].StartsWith("Range:", StringComparison.OrdinalIgnoreCase))
                        {
                            rangeHeader = lines[i].Substring(6).Trim();
                            break;
                        }
                    }

                    Serve(stream, method == "HEAD", target, rangeHeader);
                }
            }
            catch
            {
                // Client went away or timed out: nothing useful to log in a hidden server.
            }
        }

        private static string ReadHeaders(NetworkStream stream)
        {
            MemoryStream buffer = new MemoryStream();
            int matched = 0; // number of consecutive bytes matching "\r\n\r\n"
            while (buffer.Length < 32768)
            {
                int b = stream.ReadByte();
                if (b < 0) return null;
                buffer.WriteByte((byte)b);
                if ((matched == 0 || matched == 2) && b == '\r') matched++;
                else if ((matched == 1 || matched == 3) && b == '\n') matched++;
                else matched = (b == '\r') ? 1 : 0;
                if (matched == 4) return HeaderEncoding.GetString(buffer.ToArray());
            }
            return null;
        }

        private static void Serve(NetworkStream stream, bool headOnly, string target, string rangeHeader)
        {
            int query = target.IndexOfAny(new[] { '?', '#' });
            string pathPart = query >= 0 ? target.Substring(0, query) : target;
            try
            {
                pathPart = Uri.UnescapeDataString(pathPart);
            }
            catch
            {
                SendText(stream, headOnly, 400, "Bad Request", "Bad request path.");
                return;
            }

            pathPart = pathPart.Replace('\\', '/');
            if (pathPart.Length == 0 || pathPart == "/") pathPart = "/index.html";
            if (!pathPart.StartsWith("/", StringComparison.Ordinal)) pathPart = "/" + pathPart;

            string relative = pathPart.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            string fullPath;
            try
            {
                fullPath = Path.GetFullPath(Path.Combine(_root, relative));
            }
            catch
            {
                SendText(stream, headOnly, 400, "Bad Request", "Bad request path.");
                return;
            }

            if (!fullPath.StartsWith(_root, StringComparison.OrdinalIgnoreCase))
            {
                SendText(stream, headOnly, 403, "Forbidden", "Forbidden.");
                return;
            }
            if (Directory.Exists(fullPath))
            {
                fullPath = Path.Combine(fullPath, "index.html");
            }
            if (!File.Exists(fullPath))
            {
                SendText(stream, headOnly, 404, "Not Found", "Not found: " + pathPart);
                return;
            }

            byte[] data;
            try
            {
                data = File.ReadAllBytes(fullPath);
            }
            catch
            {
                SendText(stream, headOnly, 500, "Internal Server Error", "Could not read file.");
                return;
            }

            string contentType;
            if (!MimeTypes.TryGetValue(Path.GetExtension(fullPath), out contentType))
            {
                contentType = "application/octet-stream";
            }

            long start = 0;
            long end = data.Length - 1;
            bool partial = false;

            if (!string.IsNullOrEmpty(rangeHeader) &&
                rangeHeader.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase))
            {
                string spec = rangeHeader.Substring(6).Split(',')[0].Trim();
                int dash = spec.IndexOf('-');
                if (dash < 0 || data.Length == 0)
                {
                    SendRangeNotSatisfiable(stream, headOnly, data.Length);
                    return;
                }

                string first = spec.Substring(0, dash).Trim();
                string second = spec.Substring(dash + 1).Trim();
                long s;
                long e;

                if (first.Length == 0)
                {
                    long suffix;
                    if (!long.TryParse(second, NumberStyles.Integer, CultureInfo.InvariantCulture, out suffix) || suffix <= 0)
                    {
                        SendRangeNotSatisfiable(stream, headOnly, data.Length);
                        return;
                    }
                    start = Math.Max(0, data.Length - suffix);
                    end = data.Length - 1;
                    partial = true;
                }
                else
                {
                    if (!long.TryParse(first, NumberStyles.Integer, CultureInfo.InvariantCulture, out s) || s < 0 || s >= data.Length)
                    {
                        SendRangeNotSatisfiable(stream, headOnly, data.Length);
                        return;
                    }
                    if (second.Length == 0)
                    {
                        e = data.Length - 1;
                    }
                    else if (!long.TryParse(second, NumberStyles.Integer, CultureInfo.InvariantCulture, out e) || e < s)
                    {
                        SendRangeNotSatisfiable(stream, headOnly, data.Length);
                        return;
                    }
                    if (e >= data.Length) e = data.Length - 1;
                    start = s;
                    end = e;
                    partial = true;
                }
            }

            long length = data.Length == 0 ? 0 : end - start + 1;
            StringBuilder head = new StringBuilder(256);
            head.Append(partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
            head.Append("Content-Type: ").Append(contentType).Append("\r\n");
            head.Append("Content-Length: ").Append(length.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
            head.Append("Accept-Ranges: bytes\r\n");
            if (partial)
            {
                head.Append("Content-Range: bytes ")
                    .Append(start.ToString(CultureInfo.InvariantCulture)).Append('-')
                    .Append(end.ToString(CultureInfo.InvariantCulture)).Append('/')
                    .Append(data.Length.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
            }
            head.Append("Cache-Control: no-store, max-age=0\r\n");
            head.Append("X-Content-Type-Options: nosniff\r\n");
            head.Append("Connection: close\r\n\r\n");

            byte[] headBytes = HeaderEncoding.GetBytes(head.ToString());
            stream.Write(headBytes, 0, headBytes.Length);
            if (!headOnly && length > 0)
            {
                stream.Write(data, (int)start, (int)length);
            }
            stream.Flush();
        }

        private static void SendRangeNotSatisfiable(NetworkStream stream, bool headOnly, int totalLength)
        {
            string head =
                "HTTP/1.1 416 Range Not Satisfiable\r\n" +
                "Content-Range: bytes */" + totalLength.ToString(CultureInfo.InvariantCulture) + "\r\n" +
                "Content-Length: 0\r\n" +
                "Connection: close\r\n\r\n";
            byte[] headBytes = HeaderEncoding.GetBytes(head);
            stream.Write(headBytes, 0, headBytes.Length);
            stream.Flush();
        }

        private static void SendText(NetworkStream stream, bool headOnly, int code, string reason, string message)
        {
            byte[] body = Encoding.UTF8.GetBytes(message + "\n");
            StringBuilder head = new StringBuilder(160);
            head.Append("HTTP/1.1 ").Append(code.ToString(CultureInfo.InvariantCulture)).Append(' ').Append(reason).Append("\r\n");
            head.Append("Content-Type: text/plain; charset=utf-8\r\n");
            head.Append("Content-Length: ").Append(body.Length.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
            head.Append("Cache-Control: no-store\r\n");
            head.Append("Connection: close\r\n\r\n");
            byte[] headBytes = HeaderEncoding.GetBytes(head.ToString());
            stream.Write(headBytes, 0, headBytes.Length);
            if (!headOnly) stream.Write(body, 0, body.Length);
            stream.Flush();
        }
    }
}
