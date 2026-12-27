using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Mote 光尘渲染服务")]
[assembly: AssemblyDescription("本地文字与图片粒子渲染服务")]
[assembly: AssemblyCompany("Mote")]
[assembly: AssemblyProduct("Mote")]
[assembly: AssemblyVersion("0.2.0.0")]
[assembly: AssemblyFileVersion("0.2.0.0")]

namespace MoteLauncher
{
    internal static class Program
    {
        private const int DefaultPort = 4317;
        private static readonly object LogLock = new object();

        private static string baseDir;
        private static string appDir;
        private static string runtimePath;
        private static string mainScript;
        private static string iconPath;
        private static string dataDir;
        private static string logDir;
        private static string logFile;
        private static string workbenchUrl;
        private static string shutdownToken;
        private static int port = DefaultPort;

        private static Mutex instanceMutex;
        private static bool ownsMutex;
        private static Process serverProcess;
        private static NotifyIcon trayIcon;
        private static System.Windows.Forms.Timer traySignalTimer;
        private static EventWaitHandle showTrayEvent;
        private static bool trayHiddenByUser;
        private static bool selfTest;
        private static bool noBrowser;
        private static bool startHidden;
        private static bool silent;
        private static bool exiting;

        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            foreach (string argument in args)
            {
                if (string.Equals(argument, "--self-test", StringComparison.OrdinalIgnoreCase))
                {
                    selfTest = true;
                    noBrowser = true;
                }
                else if (string.Equals(argument, "--no-browser", StringComparison.OrdinalIgnoreCase))
                {
                    noBrowser = true;
                }
                else if (string.Equals(argument, "--start-hidden", StringComparison.OrdinalIgnoreCase))
                {
                    startHidden = true;
                }
                else if (string.Equals(argument, "--silent", StringComparison.OrdinalIgnoreCase))
                {
                    silent = true;
                    noBrowser = true;
                    startHidden = true;
                }
            }

            baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            appDir = Path.Combine(baseDir, "resources", "app");
            runtimePath = Path.Combine(baseDir, "runtime", "node.exe");
            mainScript = Path.Combine(appDir, "server", "main.mjs");
            iconPath = Path.Combine(baseDir, "assets", "mote.ico");
            port = ReadPort();
            workbenchUrl = "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + "/studio";

            try
            {
                dataDir = ResolveDirectory("MOTE_DATA_DIR", "data");
                logDir = ResolveDirectory("MOTE_LOG_DIR", "logs");
                logFile = Path.Combine(logDir, "mote.log");
                Directory.CreateDirectory(dataDir);
                Directory.CreateDirectory(logDir);
                RotateLog();
            }
            catch (Exception exception)
            {
                ShowFailure("无法准备 Mote 的数据文件夹：\n" + exception.Message);
                return 1;
            }

            bool createdNew;
            instanceMutex = new Mutex(true, @"Local\MoteRenderLauncher", out createdNew);
            ownsMutex = createdNew;
            if (!createdNew)
            {
                Log("Another Mote launcher instance is already running. Opening the workbench.");
                if (!startHidden) SignalExistingLauncher();
                if (!noBrowser) OpenWorkbench(true);
                return 0;
            }

            try
            {
                Log("Launcher started. baseDir=" + baseDir + " port=" + port);
                return RunCore();
            }
            catch (Exception exception)
            {
                Log("FATAL " + exception);
                return Fail("Mote 启动失败：\n" + exception.Message);
            }
            finally
            {
                try
                {
                    if (ownsMutex) instanceMutex.ReleaseMutex();
                    instanceMutex.Dispose();
                }
                catch
                {
                    // The process is ending anyway.
                }
            }
        }

        private static int RunCore()
        {
            if (!File.Exists(runtimePath) || !File.Exists(mainScript))
            {
                return Fail(
                    "Mote 的程序文件不完整。请把整个文件夹一起解压，不要只移动 Mote.exe。\n" +
                    "缺少：" + (!File.Exists(runtimePath) ? runtimePath : mainScript));
            }

            if (HealthIsMote(port))
            {
                Log("A Mote service is already running on port " + port + ".");
                if (selfTest) return 3;
                if (!noBrowser) OpenWorkbench(true);
                return 0;
            }

            if (PortIsOpen("127.0.0.1", port, 350))
            {
                return Fail(
                    "端口 " + port + " 已经被其他程序占用。\n" +
                    "请关闭占用该端口的程序后再打开 Mote。");
            }

            shutdownToken = CreateToken();
            serverProcess = StartServer();
            if (serverProcess == null) return 1;
            Log("Server process started. pid=" + serverProcess.Id);

            if (!WaitForHealth(25000))
            {
                Log("Health check did not pass within 25 seconds.");
                StopServer();
                return Fail(
                    "Mote 服务没有在 25 秒内启动。\n" +
                    "请查看运行日志：" + logFile);
            }

            Log("Mote health check passed.");

            if (selfTest)
            {
                bool ok = VerifyPages();
                Log(ok ? "SELF-TEST OK" : "SELF-TEST FAILED");
                StopServer();
                return ok ? 0 : 1;
            }

            EnsureTraySignal();
            if (silent)
            {
                Log("Silent start: tray, browser, and notifications suppressed.");
            }
            else
            {
                if (!noBrowser) OpenWorkbench(false);
                ShowTray(true);
                if (startHidden) HideTray();
            }

            traySignalTimer = new System.Windows.Forms.Timer();
            traySignalTimer.Interval = 350;
            traySignalTimer.Tick += delegate
            {
                if (showTrayEvent != null && showTrayEvent.WaitOne(0)) RestoreTray();
            };
            traySignalTimer.Start();

            Application.ApplicationExit += delegate { StopServer(); };
            AppDomain.CurrentDomain.ProcessExit += delegate { StopServer(); };
            Application.Run(new ApplicationContext());
            return 0;
        }

        private static Process StartServer()
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo();
                info.FileName = runtimePath;
                info.Arguments = "\"" + mainScript + "\"";
                info.WorkingDirectory = appDir;
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                info.RedirectStandardOutput = true;
                info.RedirectStandardError = true;
                info.StandardOutputEncoding = Encoding.UTF8;
                info.StandardErrorEncoding = Encoding.UTF8;
                info.EnvironmentVariables["MOTE_PORT"] = port.ToString(CultureInfo.InvariantCulture);
                info.EnvironmentVariables["MOTE_HOST"] = "127.0.0.1";
                info.EnvironmentVariables["MOTE_DATA_DIR"] = dataDir;
                info.EnvironmentVariables["MOTE_SHUTDOWN_TOKEN"] = shutdownToken;

                Process process = new Process();
                process.StartInfo = info;
                process.EnableRaisingEvents = true;
                process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs)
                {
                    if (eventArgs.Data != null) Log("[server] " + eventArgs.Data);
                };
                process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs)
                {
                    if (eventArgs.Data != null) Log("[server:err] " + eventArgs.Data);
                };
                process.Exited += delegate(object sender, EventArgs eventArgs)
                {
                    if (!exiting) Log("Server process exited.");
                };

                if (!process.Start()) return null;
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                return process;
            }
            catch (Exception exception)
            {
                Log("Could not start the bundled Node runtime: " + exception);
                Fail("无法启动 Mote 的内置运行时：\n" + exception.Message);
                return null;
            }
        }

        private static bool WaitForHealth(int timeoutMilliseconds)
        {
            Stopwatch stopwatch = Stopwatch.StartNew();
            while (stopwatch.ElapsedMilliseconds < timeoutMilliseconds)
            {
                if (serverProcess == null || serverProcess.HasExited) return false;
                if (HealthIsMote(port)) return true;
                Thread.Sleep(180);
            }
            return false;
        }

        private static bool HealthIsMote(int targetPort)
        {
            const string suffix = "/api/v1/health";
            string body;
            if (!ReadUrl("http://127.0.0.1:" + targetPort.ToString(CultureInfo.InvariantCulture) + suffix, 900, out body))
            {
                return false;
            }
            return body.IndexOf("\"Mote Render Service\"", StringComparison.Ordinal) >= 0;
        }

        private static bool VerifyPages()
        {
            string body;
            string root = "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture);
            if (!ReadUrl(root + "/studio", 4000, out body)) return false;
            if (body.IndexOf("Mote · 粒子工作台", StringComparison.Ordinal) < 0) return false;
            if (!ReadUrl(root + "/sdk/mote.js", 4000, out body)) return false;
            if (body.IndexOf("global.Mote = api", StringComparison.Ordinal) < 0) return false;
            if (!ReadUrl(root + "/embed/sc_000000000000", 4000, out body)) return false;
            if (body.IndexOf("embedCanvas", StringComparison.Ordinal) < 0) return false;
            return true;
        }

        private static bool ReadUrl(string url, int timeoutMilliseconds, out string body)
        {
            body = "";
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url);
                request.Method = "GET";
                request.Timeout = timeoutMilliseconds;
                request.ReadWriteTimeout = timeoutMilliseconds;
                request.Proxy = null;
                request.KeepAlive = false;
                request.AllowAutoRedirect = false;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                {
                    body = reader.ReadToEnd();
                    return (int)response.StatusCode == 200;
                }
            }
            catch
            {
                return false;
            }
        }

        private static bool PortIsOpen(string host, int targetPort, int timeoutMilliseconds)
        {
            TcpClient client = new TcpClient();
            try
            {
                IAsyncResult result = client.BeginConnect(host, targetPort, null, null);
                if (!result.AsyncWaitHandle.WaitOne(timeoutMilliseconds)) return false;
                client.EndConnect(result);
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                client.Close();
            }
        }

        private static void OpenWorkbench(bool quietOnFailure)
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(workbenchUrl);
                info.UseShellExecute = true;
                Process.Start(info);
            }
            catch (Exception exception)
            {
                Log("Could not open the default browser: " + exception.Message);
                if (!quietOnFailure)
                {
                    MessageBox.Show(
                        "Mote 已经启动，但无法自动打开浏览器。\n请在浏览器里打开：\n" + workbenchUrl,
                        "Mote 光尘",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information);
                }
            }
        }

        private static void EnsureTraySignal()
        {
            if (showTrayEvent != null) return;
            try
            {
                bool createdEvent;
                showTrayEvent = new EventWaitHandle(
                    false,
                    EventResetMode.AutoReset,
                    @"Local\MoteShowTray",
                    out createdEvent);
            }
            catch (Exception exception)
            {
                Log("Could not create the tray restore signal: " + exception.Message);
            }
        }

        private static void ShowTray(bool showWelcomeBalloon)
        {
            EnsureTraySignal();
            if (trayIcon != null)
            {
                trayIcon.Visible = true;
                return;
            }

            ContextMenuStrip menu = new ContextMenuStrip();

            ToolStripMenuItem openItem = new ToolStripMenuItem("打开粒子工作台");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += delegate { OpenWorkbench(true); };
            menu.Items.Add(openItem);

            ToolStripMenuItem hideItem = new ToolStripMenuItem("隐藏托盘图标（服务继续运行）");
            hideItem.Click += delegate { HideTray(); };
            menu.Items.Add(hideItem);

            menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem dataItem = new ToolStripMenuItem("打开数据文件夹");
            dataItem.Click += delegate { OpenWithShell("explorer.exe", dataDir); };
            menu.Items.Add(dataItem);

            ToolStripMenuItem logItem = new ToolStripMenuItem("查看运行日志");
            logItem.Click += delegate { OpenWithShell("notepad.exe", logFile); };
            menu.Items.Add(logItem);

            ToolStripMenuItem guideItem = new ToolStripMenuItem("打开使用说明");
            guideItem.Click += delegate
            {
                string guide = Path.Combine(baseDir, "使用说明.txt");
                if (File.Exists(guide)) OpenWithShell("notepad.exe", guide);
            };
            menu.Items.Add(guideItem);

            menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem exitItem = new ToolStripMenuItem("退出 Mote");
            exitItem.Click += delegate { ExitMote(); };
            menu.Items.Add(exitItem);

            Icon icon = null;
            try
            {
                icon = File.Exists(iconPath)
                    ? new Icon(iconPath)
                    : Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch (Exception exception)
            {
                Log("Could not load the tray icon: " + exception.Message);
            }

            trayIcon = new NotifyIcon();
            trayIcon.Icon = icon ?? SystemIcons.Application;
            trayIcon.Text = "Mote · 光尘渲染服务（运行中）";
            trayIcon.ContextMenuStrip = menu;
            trayIcon.Visible = true;
            trayIcon.DoubleClick += delegate { OpenWorkbench(true); };
            trayIcon.BalloonTipTitle = "Mote 正在后台运行";
            trayIcon.BalloonTipText = "双击托盘图标重新打开工作台；右键可以退出。";
            if (showWelcomeBalloon) trayIcon.ShowBalloonTip(2600);
        }

        private static void HideTray()
        {
            if (trayIcon == null) return;
            trayIcon.Visible = false;
            trayHiddenByUser = true;
            Log("Tray icon hidden by the user. Service remains running.");
        }

        private static void RestoreTray()
        {
            if (trayIcon == null)
            {
                ShowTray(false);
                trayHiddenByUser = false;
                trayIcon.ShowBalloonTip(
                    2200,
                    "Mote 正在后台运行",
                    "托盘图标已显示。右键可以隐藏或退出。",
                    ToolTipIcon.Info);
                Log("Tray icon restored because Mote.exe was opened again.");
                return;
            }
            if (!trayHiddenByUser) return;
            trayIcon.Visible = true;
            trayHiddenByUser = false;
            trayIcon.ShowBalloonTip(
                2200,
                "Mote 仍在后台运行",
                "托盘图标已恢复。右键可以再次隐藏或退出。",
                ToolTipIcon.Info);
            Log("Tray icon restored because Mote.exe was opened again.");
        }

        private static void SignalExistingLauncher()
        {
            try
            {
                using (EventWaitHandle signal = new EventWaitHandle(
                    false,
                    EventResetMode.AutoReset,
                    @"Local\MoteShowTray"))
                {
                    signal.Set();
                }
            }
            catch (Exception exception)
            {
                Log("Could not signal the existing launcher: " + exception.Message);
            }
        }

        private static void OpenWithShell(string executable, string argument)
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(executable, "\"" + argument + "\"");
                info.UseShellExecute = false;
                Process.Start(info);
            }
            catch (Exception exception)
            {
                Log("Could not open " + argument + ": " + exception.Message);
            }
        }

        private static void ExitMote()
        {
            if (exiting) return;
            exiting = true;
            Log("Exit requested from the tray menu.");
            if (traySignalTimer != null)
            {
                traySignalTimer.Stop();
                traySignalTimer.Dispose();
                traySignalTimer = null;
            }
            if (trayIcon != null)
            {
                trayIcon.Visible = false;
                trayIcon.Dispose();
                trayIcon = null;
            }
            StopServer();
            Application.Exit();
        }

        private static void StopServer()
        {
            Process process = serverProcess;
            if (process == null) return;

            try
            {
                if (process.HasExited) return;
                if (!string.IsNullOrEmpty(shutdownToken))
                {
                    try
                    {
                        HttpWebRequest request = (HttpWebRequest)WebRequest.Create(
                            "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + "/api/v1/shutdown");
                        request.Method = "POST";
                        request.Headers["X-Mote-Shutdown-Token"] = shutdownToken;
                        request.ContentLength = 0;
                        request.Timeout = 1500;
                        request.ReadWriteTimeout = 1500;
                        request.Proxy = null;
                        request.KeepAlive = false;
                        using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                        {
                            // The server replies first, then exits gracefully.
                        }
                    }
                    catch (Exception exception)
                    {
                        Log("Graceful shutdown request failed: " + exception.Message);
                    }

                    if (process.WaitForExit(5000))
                    {
                        Log("Server stopped gracefully.");
                        serverProcess = null;
                        return;
                    }
                }

                process.Kill();
                process.WaitForExit(3000);
                Log("Server process was stopped with Kill().");
                serverProcess = null;
            }
            catch (Exception exception)
            {
                Log("StopServer: " + exception.Message);
            }
        }

        private static string CreateToken()
        {
            byte[] bytes = new byte[32];
            using (RNGCryptoServiceProvider generator = new RNGCryptoServiceProvider())
            {
                generator.GetBytes(bytes);
            }
            StringBuilder builder = new StringBuilder(bytes.Length * 2);
            foreach (byte value in bytes) builder.Append(value.ToString("x2", CultureInfo.InvariantCulture));
            return builder.ToString();
        }

        private static int ReadPort()
        {
            string raw = Environment.GetEnvironmentVariable("MOTE_PORT");
            int parsed;
            if (!string.IsNullOrWhiteSpace(raw) &&
                int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed) &&
                parsed >= 1024 && parsed <= 65535)
            {
                return parsed;
            }
            return DefaultPort;
        }

        private static string ResolveDirectory(string environmentVariable, string localLeaf)
        {
            string value = Environment.GetEnvironmentVariable(environmentVariable);
            if (string.IsNullOrWhiteSpace(value))
            {
                value = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Mote",
                    localLeaf);
            }
            else if (!Path.IsPathRooted(value))
            {
                value = Path.Combine(baseDir, value);
            }
            return Path.GetFullPath(value);
        }

        private static void RotateLog()
        {
            try
            {
                if (!File.Exists(logFile)) return;
                FileInfo info = new FileInfo(logFile);
                if (info.Length <= 2 * 1024 * 1024) return;
                string oldFile = logFile + ".old";
                if (File.Exists(oldFile)) File.Delete(oldFile);
                File.Move(logFile, oldFile);
            }
            catch
            {
                // A log rotation failure must never prevent the app from starting.
            }
        }

        private static void Log(string message)
        {
            if (string.IsNullOrEmpty(logFile)) return;
            try
            {
                lock (LogLock)
                {
                    File.AppendAllText(
                        logFile,
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) +
                        " " + message + Environment.NewLine,
                        new UTF8Encoding(false));
                }
            }
            catch
            {
                // Logging is best effort.
            }
        }

        private static int Fail(string message)
        {
            Log("ERROR " + message.Replace("\r", " ").Replace("\n", " | "));
            if (!selfTest)
            {
                MessageBox.Show(message, "Mote 光尘", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            return 1;
        }

        private static void ShowFailure(string message)
        {
            if (!selfTest)
            {
                MessageBox.Show(message, "Mote 光尘", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}
