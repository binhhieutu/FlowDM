# Only disposable GitHub-hosted Windows runners. Never select a drive by number.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$env:RUNNER_TEMP) {
    throw 'Disposable GitHub runner required'
}
$root = Join-Path $env:RUNNER_TEMP ('flowdm-ci-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $root | Out-Null
foreach ($fsType in 'FAT32','exFAT') {
    $image = Join-Path $root "$fsType.vhd"
    if (Test-Path -LiteralPath $image) { throw 'Image must be new' }
    $commands = Join-Path $root "$fsType.txt"
    @("create vdisk file=""$image"" maximum=160 type=expandable", "select vdisk file=""$image""", 'attach vdisk') | Set-Content -LiteralPath $commands -Encoding ascii
    diskpart.exe /s $commands
    if ($LASTEXITCODE -ne 0) { throw 'Virtual disk creation failed' }
    try {
        $disk = Get-DiskImage -ImagePath $image | Get-Disk
        if (@($disk).Count -ne 1 -or $disk.IsSystem -or $disk.IsBoot -or $disk.Size -ne 160MB -or $disk.PartitionStyle -ne 'RAW') { throw 'Unexpected disk' }
        $part = $disk | Initialize-Disk -PartitionStyle MBR -PassThru | New-Partition -UseMaximumSize -AssignDriveLetter
        $volume = $part | Format-Volume -FileSystem $fsType -NewFileSystemLabel FlowDMCI -Confirm:$false
        if ($volume.FileSystem -ne $fsType -or !$volume.DriveLetter) { throw 'Unexpected volume' }
        node scripts/test-windows-vhd.cjs ($volume.DriveLetter + ':\') $fsType.ToUpperInvariant()
        if ($LASTEXITCODE -ne 0) { throw 'Filesystem test failed' }
    } finally { Dismount-DiskImage -ImagePath $image }
}
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$installer = (Resolve-Path -LiteralPath "dist\FlowDM Setup $version.exe").Path
$dest = Join-Path $root 'install'
$result = Start-Process -FilePath $installer -ArgumentList @('/S',"/D=$dest") -PassThru -Wait -WindowStyle Hidden
if ($result.ExitCode -ne 0 -or !(Test-Path -LiteralPath "$dest\FlowDM.exe")) { throw 'NSIS install failed' }
$uri = 'HKCU:\Software\Classes\flowdm\shell\open\command'
if ((Get-Item -LiteralPath $uri).GetValue('') -ne ('"' + $dest + '\FlowDM.exe" -- "%1"')) { throw 'Unexpected flowdm:// association' }
if ((Get-FileHash -LiteralPath "$dest\resources\app.asar").Hash -ne (Get-FileHash 'dist\win-unpacked\resources\app.asar').Hash) { throw 'Installed application mismatch' }
$uninstaller = (Resolve-Path -LiteralPath "$dest\Uninstall FlowDM.exe").Path
if ((Split-Path -Parent $uninstaller) -ne $dest) { throw 'Unexpected uninstaller path' }
$result = Start-Process -FilePath $uninstaller -ArgumentList '/S' -PassThru -Wait -WindowStyle Hidden
if ($result.ExitCode -ne 0 -or (Test-Path -LiteralPath "$dest\FlowDM.exe")) { throw 'NSIS uninstall failed' }
if (Test-Path -LiteralPath $uri) { throw 'Stale URI association' }
Write-Output 'NSIS per-user install, ASAR check and uninstall passed'
