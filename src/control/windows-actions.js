const { spawn } = require("node:child_process");
const { validateAction, APPLICATIONS } = require("./action-policy");

function encodePowerShell(script) {
  return Buffer.from(script, "utf16le").toString("base64");
}

function encodeActionBase64(action) {
  return Buffer.from(JSON.stringify(action), "utf8").toString("base64");
}

function abortError(reason = "Windows action cancelled") {
  const error = new Error(reason);
  error.name = "AbortError";
  return error;
}

function runFixedPowerShell(script, timeout = 10000, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const child = spawn("powershell.exe", [
      "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
      "-EncodedCommand", encodePowerShell(script),
    ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      fn(value);
    };
    const onAbort = () => {
      child.kill();
      finish(reject, abortError());
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(reject, new Error("Windows action timed out"));
    }, timeout);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", (error) => finish(reject, error));
    child.on("close", (code) => {
      if (code !== 0) finish(reject, new Error(stderr.trim() || "Windows action failed"));
      else finish(resolve, stdout.trim());
    });
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function parseOutput(output) {
  if (!output) return {};
  try { return JSON.parse(output); } catch { return { output }; }
}

async function executeWindowsAction(input, { signal, timeout = 15000 } = {}) {
  const action = validateAction(input);
  if (process.platform !== "win32") throw new Error("Computer control is available on Windows only");
  if (signal?.aborted) throw abortError();
  // Pure ASCII base64 prevents any quote (straight or typographic) or expression from executing as PowerShell code.
  const actionB64 = encodeActionBase64(action);
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -Name Dpi -Namespace Marjin -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
[Marjin.Dpi]::SetProcessDPIAware() | Out-Null
$actionJson = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${actionB64}'))
$action = $actionJson | ConvertFrom-Json
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class MarjinInput {
  [StructLayout(LayoutKind.Explicit, Size=40)] public struct INPUT {
    [FieldOffset(0)] public uint type;
    [FieldOffset(8)] public MOUSEINPUT mi;
    [FieldOffset(8)] public KEYBDINPUT ki;
    [FieldOffset(8)] public HARDWAREINPUT hi;
  }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct HARDWAREINPUT { public uint uMsg; public ushort wParamL; public ushort wParamH; }
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int command);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
  public static bool Click(string button) {
    uint downFlag = button == "right" ? 0x0008u : button == "middle" ? 0x0020u : 0x0002u;
    uint upFlag = downFlag << 1;
    var items = new INPUT[2];
    items[0].type = 0;
    items[0].mi.dwFlags = downFlag;
    items[1].type = 0;
    items[1].mi.dwFlags = upFlag;
    return SendInput(2, items, Marshal.SizeOf(typeof(INPUT))) == 2;
  }
  public static bool Scroll(int delta) {
    var items = new INPUT[1];
    items[0].type = 0;
    items[0].mi.dwFlags = 0x0800u;
    items[0].mi.mouseData = unchecked((uint)delta);
    return SendInput(1, items, Marshal.SizeOf(typeof(INPUT))) == 1;
  }
  public static string Title(IntPtr hWnd) {
    var text = new StringBuilder(512);
    GetWindowText(hWnd, text, text.Capacity);
    return text.ToString();
  }
  public static List<object> Windows() {
    var result = new List<object>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      var title = Title(hWnd);
      if (String.IsNullOrWhiteSpace(title)) return true;
      uint pid; GetWindowThreadProcessId(hWnd, out pid);
      result.Add(new { hwnd = hWnd.ToInt64(), title, pid });
      return true;
    }, IntPtr.Zero);
    return result;
  }
  public static IntPtr FindTitle(string wanted) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      var title = Title(hWnd);
      if (String.Equals(title, wanted, StringComparison.OrdinalIgnoreCase) ||
          title.IndexOf(wanted, StringComparison.OrdinalIgnoreCase) >= 0) {
        found = hWnd; return false;
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static bool Activate(IntPtr hWnd) {
    uint processId; uint targetThread = GetWindowThreadProcessId(hWnd, out processId);
    uint currentThread = GetCurrentThreadId();
    bool attached = targetThread != currentThread && AttachThreadInput(currentThread, targetThread, true);
    ShowWindow(hWnd, 9);
    BringWindowToTop(hWnd);
    bool changed = SetForegroundWindow(hWnd);
    if (attached) AttachThreadInput(currentThread, targetThread, false);
    return changed || GetForegroundWindow() == hWnd;
  }
}
"@
$result = @{ ok = $true; type = [string]$action.type }
if ($action.type -eq 'mouse_move') {
  if (-not [MarjinInput]::SetCursorPos([int]$action.x, [int]$action.y)) { throw "Windows rejected the cursor move" }
  $result.summary = "Cursor moved"
} elseif ($action.type -eq 'mouse_click') {
  if ($null -ne $action.x -and $null -ne $action.y) {
    if (-not [MarjinInput]::SetCursorPos([int]$action.x, [int]$action.y)) { throw "Windows rejected the cursor move" }
  }
  1..([int]$action.clicks) | ForEach-Object {
    if (-not [MarjinInput]::Click([string]$action.button)) { throw "Windows rejected the mouse click" }
  }
  $result.summary = "Mouse click completed"
} elseif ($action.type -eq 'mouse_double_click') {
  if ($null -ne $action.x -and $null -ne $action.y) {
    if (-not [MarjinInput]::SetCursorPos([int]$action.x, [int]$action.y)) { throw "Windows rejected the cursor move" }
  }
  if (-not [MarjinInput]::Click('left')) { throw "Windows rejected the first click" }
  Start-Sleep -Milliseconds 40
  if (-not [MarjinInput]::Click('left')) { throw "Windows rejected the second click" }
  $result.summary = "Double-click completed"
} elseif ($action.type -eq 'mouse_scroll') {
  if (-not [MarjinInput]::Scroll([int]$action.delta)) { throw "Windows rejected the scroll event" }
  $result.summary = "Mouse scrolled"
} elseif ($action.type -eq 'keyboard_type') {
  Add-Type -AssemblyName System.Windows.Forms
  $sendText = ""
  foreach ($char in $action.text.ToCharArray()) {
    switch ([string]$char) {
      '+' { $sendText += '{+}' }
      '^' { $sendText += '{^}' }
      '%' { $sendText += '{%}' }
      '~' { $sendText += '{~}' }
      '(' { $sendText += '{(}' }
      ')' { $sendText += '{)}' }
      '{' { $sendText += '{{}' }
      '}' { $sendText += '{}}' }
      default { $sendText += [string]$char }
    }
  }
  [System.Windows.Forms.SendKeys]::SendWait($sendText)
  $result.summary = "Text typed"
} elseif ($action.type -eq 'keyboard_press') {
  $parts = ([string]$action.key).Split('+')
  $modifiers = @()
  $primary = $parts[$parts.Length - 1]
  if ($parts.Length -gt 1) { $modifiers = $parts[0..($parts.Length - 2)] }
  Add-Type -AssemblyName System.Windows.Forms
  $prefix = ""
  foreach ($modifier in $modifiers) {
    if ($modifier -eq 'CTRL') { $prefix += '^' }
    elseif ($modifier -eq 'ALT') { $prefix += '%' }
    elseif ($modifier -eq 'SHIFT') { $prefix += '+' }
    elseif ($modifier -eq 'WIN') { throw "The Windows key is not supported in a text chord" }
  }
  $special = @{ ENTER='{ENTER}'; ESC='{ESC}'; TAB='{TAB}'; BACKSPACE='{BACKSPACE}'; DELETE='{DEL}'; SPACE='{SPACE}'; UP='{UP}'; DOWN='{DOWN}'; LEFT='{LEFT}'; RIGHT='{RIGHT}'; HOME='{HOME}'; END='{END}'; PAGEUP='{PGUP}'; PAGEDOWN='{PGDN}'; F1='{F1}'; F2='{F2}'; F3='{F3}'; F4='{F4}'; F5='{F5}'; F6='{F6}'; F7='{F7}'; F8='{F8}'; F9='{F9}'; F10='{F10}'; F11='{F11}'; F12='{F12}' }
  $keyText = if ($special.ContainsKey($primary)) { $special[$primary] } elseif ($primary.Length -eq 1) { $primary.ToLowerInvariant() } else { throw "Unsupported key" }
  [System.Windows.Forms.SendKeys]::SendWait($prefix + $keyText)
  $result.summary = "Key pressed"
} elseif ($action.type -eq 'launch_application') {
  $apps = @{ ${Object.keys(APPLICATIONS).map((id) => `'${id}'='${APPLICATIONS[id].executable}'`).join(";")} }
  $name = [string]$action.application
  if ($apps.ContainsKey($name)) { Start-Process -FilePath $apps[$name] }
  else {
    $hit = Get-StartApps | Where-Object { $_.Name -like "*$name*" } | Sort-Object { $_.Name.Length } | Select-Object -First 1
    if (-not $hit) { throw "Application not found: $name" }
    if ($hit.Name -match 'PowerShell|Command Prompt|Terminal|Registry') { throw "That application is not allowed" }
    Start-Process "shell:AppsFolder\\$($hit.AppID)"
  }
   $result.summary = "Application launch requested"
} elseif ($action.type -eq 'open_url') {
  $process = Start-Process -FilePath ([string]$action.url) -PassThru
  $result.pid = $process.Id; $result.url = [string]$action.url; $result.summary = "Default browser launch requested"
} elseif ($action.type -eq 'focus_window') {
  $handle = [MarjinInput]::FindTitle([string]$action.title)
  if ($handle -eq [IntPtr]::Zero) { throw "Window not found: $($action.title)" }
  $activated = $false
  try {
    $shell = New-Object -ComObject WScript.Shell
    $activated = $shell.AppActivate([string]$action.title)
  } catch {}
  if (-not $activated) { $activated = [MarjinInput]::Activate($handle) }
  Start-Sleep -Milliseconds 120
  $foreground = [MarjinInput]::GetForegroundWindow()
  if ($foreground -ne $handle) { [MarjinInput]::Activate($handle) | Out-Null; Start-Sleep -Milliseconds 120; $foreground = [MarjinInput]::GetForegroundWindow() }
  if (-not $activated -or $foreground -ne $handle) { throw "Window focus could not be verified" }
  $result.title = [MarjinInput]::Title($foreground); $result.summary = "Window focused and verified"
} elseif ($action.type -eq 'get_active_window') {
  $handle = [MarjinInput]::GetForegroundWindow()
  if ($handle -eq [IntPtr]::Zero) { throw "No active window was found" }
  $processId = 0; [MarjinInput]::GetWindowThreadProcessId($handle, [ref]$processId) | Out-Null
  $result.window = @{ hwnd = $handle.ToInt64(); title = [MarjinInput]::Title($handle); pid = $processId }; $result.summary = "Active window returned"
} elseif ($action.type -eq 'list_windows') {
  $result.windows = [MarjinInput]::Windows(); $result.summary = "Visible windows returned"
}
[pscustomobject]$result | ConvertTo-Json -Compress -Depth 5
`;
  const output = await runFixedPowerShell(script, timeout, signal);
  const data = parseOutput(output);
  return { ok: true, action, data, summary: data.summary || "Windows action completed" };
}

module.exports = { executeWindowsAction, runFixedPowerShell, encodeActionBase64, abortError };
