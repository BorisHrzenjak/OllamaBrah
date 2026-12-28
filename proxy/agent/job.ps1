# Fixed Windows supervisor. User code is data on stdin, never PowerShell source
# interpolated into this host. Fail closed if Windows cannot own the whole tree.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
    Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class AgentJob {
    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int type, IntPtr info, uint size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    public static void OwnTree() {
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION starts with two 64-bit time
        // limits followed by LimitFlags. The job handle lives until host exit.
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        byte[] limits = new byte[IntPtr.Size == 8 ? 144 : 112];
        BitConverter.GetBytes(0x2000).CopyTo(limits, 16); // KILL_ON_JOB_CLOSE
        var pin = GCHandle.Alloc(limits, GCHandleType.Pinned);
        try {
            if (job == IntPtr.Zero || !SetInformationJobObject(job, 9, pin.AddrOfPinnedObject(), (uint)limits.Length)
                || !AssignProcessToJobObject(job, Process.GetCurrentProcess().Handle))
                throw new InvalidOperationException("Windows could not attach the process job.");
        } finally { pin.Free(); }
        // The parent owns the only write end. Its unexpected exit closes stdin.
        ThreadPool.QueueUserWorkItem(delegate { Console.ReadLine(); Environment.Exit(1); });
    }
}
'@
    # Signal readiness after compilation. The parent rechecks access and file
    # identities before it hands over any executable or argument.
    [Console]::Out.Write('!')
    $line = [Console]::ReadLine()
    if ($null -eq $line) { exit 1 }
    $request = $line | ConvertFrom-Json
    [AgentJob]::OwnTree()
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $request.executable
    $start.Arguments = $request.arguments
    $start.WorkingDirectory = $request.cwd
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    if ($request.script) {
        # Hold a read lock on the approved bytes until the worker exits.
        $file = [IO.File]::Open($request.script, 'Open', 'Read', 'Read')
        $reader = [IO.StreamReader]::new($file, [Text.Encoding]::UTF8, $true)
        if (![string]::Equals($reader.ReadToEnd(), $request.code, [StringComparison]::Ordinal)) {
            throw 'Temporary script changed before launch.'
        }
    }
    $worker = [Diagnostics.Process]::Start($start)
    $worker.StandardInput.Close()
    $worker.WaitForExit()
    exit $worker.ExitCode
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
