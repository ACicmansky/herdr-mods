using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

class Program
{
    [DllImport("kernel32.dll", SetLastError = true, ExactSpelling = true)]
    static extern bool FreeConsole();

    static string logFile = Path.Combine(Path.GetTempPath(), "leaf-launcher.log");

    static void Log(string msg)
    {
        for (int i = 0; i < 5; i++)
        {
            try
            {
                using (var fs = new FileStream(logFile, FileMode.Append, FileAccess.Write, FileShare.ReadWrite))
                using (var sw = new StreamWriter(fs))
                {
                    sw.WriteLine(string.Format("[{0}] {1}", DateTime.Now.ToString("HH:mm:ss.fff"), msg));
                    break;
                }
            }
            catch { System.Threading.Thread.Sleep(20); }
        }
    }

    static void Main(string[] args)
    {
        FreeConsole();

        if (args.Length == 0) return;
        string raw = (args.Length == 1 ? args[0] : string.Join(" ", args)).Trim();
        raw = raw.Trim('"', '\'');
        Log("Main called with: " + raw);

        try
        {
            if (raw.StartsWith("file://", StringComparison.OrdinalIgnoreCase))
            {
                if (raw.StartsWith("file:///", StringComparison.OrdinalIgnoreCase))
                {
                    raw = raw.Substring(8);
                }
                else
                {
                    raw = raw.Substring(7);
                    if (raw.StartsWith("localhost/", StringComparison.OrdinalIgnoreCase))
                        raw = raw.Substring("localhost/".Length);
                }

                int hash = raw.IndexOf('#');
                if (hash != -1)
                {
                    Log("Stripped fragment: " + raw.Substring(hash + 1));
                    raw = raw.Substring(0, hash);
                }

                raw = Uri.UnescapeDataString(raw);
                Log("Unescaped to: " + raw);
            }

            // Try opening inside Herdr as a new tab first
            bool openedInHerdr = TryOpenInHerdr(raw);
            Log("openedInHerdr result: " + openedInHerdr);
            if (!openedInHerdr)
            {
                OpenInWindowsTerminal(raw);
            }
        }
        catch (Exception ex)
        {
            Log("Main exception: " + ex.ToString());
            OpenInWindowsTerminal(raw);
        }
    }

    static bool TryOpenInHerdr(string raw)
    {
        Log("Entering TryOpenInHerdr");
        try
        {
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string herdrPath = Path.Combine(localAppData, @"Programs\herdr-app\herdr-app.exe");
            if (!File.Exists(herdrPath))
            {
                Log("herdrPath does not exist: " + herdrPath);
                return false;
            }

            // Check herdr status
            ProcessStartInfo psiStatus = new ProcessStartInfo();
            psiStatus.FileName = herdrPath;
            psiStatus.Arguments = "status";
            psiStatus.UseShellExecute = false;
            psiStatus.RedirectStandardOutput = true;
            psiStatus.RedirectStandardError = false;
            psiStatus.CreateNoWindow = true;

            using (Process pStatus = Process.Start(psiStatus))
            {
                if (pStatus == null)
                {
                    Log("pStatus is null");
                    return false;
                }
                string json = pStatus.StandardOutput.ReadToEnd();
                pStatus.WaitForExit(1500);
                Log("Status json: " + json.Replace("\r", "").Replace("\n", " "));

                if (pStatus.ExitCode != 0 || string.IsNullOrEmpty(json))
                {
                    Log("Status exit code " + pStatus.ExitCode + " or empty json");
                    return false;
                }

                bool isWsl = json.Contains("\"space\": \"wsl/") || json.Contains("\"space\":\"wsl/");
                Log("isWsl: " + isWsl);

                string targetPath;
                if (isWsl)
                {
                    targetPath = ToLinuxPath(raw);
                }
                else
                {
                    targetPath = ToWindowsPath(raw);
                }
                Log("targetPath: " + targetPath);

                string fileName = ExtractFileName(targetPath);
                string argvJson = "[\"leaf\", " + JsonString(targetPath) + "]";

                ProcessStartInfo psiTab = new ProcessStartInfo();
                psiTab.FileName = herdrPath;
                if (!string.IsNullOrEmpty(fileName))
                {
                    psiTab.Arguments = string.Format("do tab.new --name {0} --argv {1}", QuoteArg(fileName), QuoteArg(argvJson));
                }
                else
                {
                    psiTab.Arguments = string.Format("do tab.new --argv {0}", QuoteArg(argvJson));
                }
                psiTab.UseShellExecute = false;
                psiTab.RedirectStandardOutput = true;
                psiTab.RedirectStandardError = false;
                psiTab.CreateNoWindow = true;

                Log("Running: " + psiTab.FileName + " " + psiTab.Arguments);

                using (Process pTab = Process.Start(psiTab))
                {
                    if (pTab == null)
                    {
                        Log("pTab is null");
                        return false;
                    }
                    string res = pTab.StandardOutput.ReadToEnd();
                    pTab.WaitForExit(3000);
                    Log(string.Format("Tab exit {0}, res: {1}", pTab.ExitCode, res.Trim()));
                    return pTab.ExitCode == 0 && (res.Contains("\"tab\"") || res.Contains("\"terminal\""));
                }
            }
        }
        catch (Exception ex)
        {
            Log("TryOpenInHerdr exception: " + ex.ToString());
            return false;
        }
    }

    static string ToLinuxPath(string raw)
    {
        string p = raw.Replace('\\', '/');

        // Strip any leading slashes (e.g. from "//wsl.localhost" or "/wsl.localhost")
        while (p.StartsWith("/"))
            p = p.Substring(1);

        // Handle wsl.localhost/<distro>/ or wsl$/<distro>/
        if (p.StartsWith("wsl.localhost/", StringComparison.OrdinalIgnoreCase))
        {
            int slash = p.IndexOf('/', "wsl.localhost/".Length);
            if (slash != -1)
                return p.Substring(slash); // e.g. "/home/andrej/..."
            return "/"; // just the distro: its root
        }
        if (p.StartsWith("wsl$/", StringComparison.OrdinalIgnoreCase))
        {
            int slash = p.IndexOf('/', "wsl$/".Length);
            if (slash != -1)
                return p.Substring(slash);
            return "/";
        }

        // Handle C:/home/ or home/ -> /home/
        if (p.StartsWith("C:/home/", StringComparison.OrdinalIgnoreCase))
            return "/" + p.Substring("C:/".Length);
        if (p.StartsWith("home/", StringComparison.OrdinalIgnoreCase))
            return "/" + p;

        // Handle C:/mnt/c/ -> /mnt/c/
        if (p.StartsWith("C:/mnt/c/", StringComparison.OrdinalIgnoreCase))
            return "/mnt/c/" + p.Substring("C:/mnt/c/".Length);

        // Handle Windows drive: C:/... -> /mnt/c/... (the slash must follow the colon:
        // "a:b.md" is a name with a colon in it, not drive a:)
        if (p.Length >= 3 && IsAsciiLetter(p[0]) && p[1] == ':' && p[2] == '/')
        {
            char drive = char.ToLowerInvariant(p[0]);
            return "/mnt/" + drive + p.Substring(2);
        }

        if (!p.StartsWith("/"))
            p = "/" + p;

        return p;
    }

    static string ToWindowsPath(string raw)
    {
        string p = raw.Replace('/', '\\');

        while (p.StartsWith("\\"))
            p = p.Substring(1);

        if (p.StartsWith("wsl.localhost\\", StringComparison.OrdinalIgnoreCase) || p.StartsWith("wsl$\\", StringComparison.OrdinalIgnoreCase))
            return "\\\\" + p;

        if (p.StartsWith("home\\", StringComparison.OrdinalIgnoreCase))
            return @"C:\home\" + p.Substring(5);

        if (p.StartsWith("mnt\\c\\", StringComparison.OrdinalIgnoreCase))
            return @"C:\" + p.Substring(6);

        if (p.Length >= 6 && p.StartsWith("mnt\\", StringComparison.OrdinalIgnoreCase) && IsAsciiLetter(p[4]) && p[5] == '\\')
        {
            char drive = char.ToUpperInvariant(p[4]);
            return drive + @":\" + p.Substring(6);
        }

        return p;
    }

    static bool IsAsciiLetter(char c)
    {
        return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
    }

    static string ExtractFileName(string path)
    {
        string trimmed = path.TrimEnd('/', '\\');
        if (trimmed.Length == 2 && IsAsciiLetter(trimmed[0]) && trimmed[1] == ':')
            return "";
        int sep = trimmed.LastIndexOfAny(new[] { '/', '\\' });
        return sep >= 0 ? trimmed.Substring(sep + 1) : trimmed;
    }

    static string JsonString(string s)
    {
        var sb = new StringBuilder();
        sb.Append('"');
        foreach (char c in s)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\b': sb.Append("\\b"); break;
                case '\f': sb.Append("\\f"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20)
                        sb.AppendFormat("\\u{0:x4}", (int)c);
                    else
                        sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }

    static string QuoteArg(string arg)
    {
        var sb = new StringBuilder();
        sb.Append('"');
        int backslashes = 0;
        foreach (char c in arg)
        {
            if (c == '\\')
            {
                backslashes++;
            }
            else if (c == '"')
            {
                sb.Append('\\', backslashes * 2 + 1);
                sb.Append('"');
                backslashes = 0;
            }
            else
            {
                if (backslashes > 0)
                {
                    sb.Append('\\', backslashes);
                    backslashes = 0;
                }
                sb.Append(c);
            }
        }
        if (backslashes > 0)
            sb.Append('\\', backslashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    static void OpenInWindowsTerminal(string raw)
    {
        string winPath = ToWindowsPath(raw);
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string leafPath = Path.Combine(localAppData, @"Programs\leaf\leaf.exe");
        if (!File.Exists(leafPath))
        {
            string binLeaf = Path.Combine(userProfile, @"bin\leaf.exe");
            if (File.Exists(binLeaf)) leafPath = binLeaf;
            else leafPath = "leaf";
        }
        string wtPath = Path.Combine(localAppData, @"Microsoft\WindowsApps\wt.exe");

        ProcessStartInfo psi = new ProcessStartInfo();
        if (File.Exists(wtPath))
        {
            psi.FileName = wtPath;
            psi.Arguments = string.Format("--title leaf {0} {1}", QuoteArg(leafPath), QuoteArg(winPath));
        }
        else
        {
            psi.FileName = leafPath;
            psi.Arguments = QuoteArg(winPath);
        }
        psi.UseShellExecute = true;
        Process.Start(psi);
    }
}
