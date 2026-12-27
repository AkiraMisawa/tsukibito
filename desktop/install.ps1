# Installs tsukibito on Windows, or replaces it with the build that is there now. README.md has the command.
# Takes the address of the folder with the builds from $url. Removes the app instead if $remove is true.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # Showing the progress makes the download many times slower.
  $url = $url.TrimEnd('/')
  $folder = "$env:LOCALAPPDATA\Programs\tsukibito"
  $program = "$folder\tsukibito.exe"
  $new = "$folder.new"
  $old = "$folder.old"
  $registry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion'

  # Windows refuses a change while a program that has just ended, or a virus scanner, still uses a file.
  function Retry($change) {
    $deadline = (Get-Date).AddSeconds(60)
    while ($true) {
      try { return & $change } catch { if ((Get-Date) -gt $deadline) { throw } }
      Start-Sleep -Milliseconds 200
    }
  }

  function Remove-Folder($path) {
    Retry { if (Test-Path $path) { Remove-Item $path -Recurse -Force } }
  }

  function Close-App {
    if (-not (Test-Path $program)) { return }
    'Waiting until tsukibito has closed'
    & $program --quit | Out-Null
    # Its programs, such as the runtime of Copilot, end a moment later.
    while (Get-Process | Where-Object Path -Like "$folder\*") { Start-Sleep -Milliseconds 200 }
  }

  if ($remove) {
    Close-App
    Remove-Folder $folder
    Remove-Item "$([Environment]::GetFolderPath('Programs'))\tsukibito.lnk" -ErrorAction Ignore
    Remove-ItemProperty "$registry\Run" tsukibito -ErrorAction Ignore
    Remove-Item "$registry\Uninstall\tsukibito" -ErrorAction Ignore
    'tsukibito is gone. Your data is still in .tsukibito in your user folder.'
    return
  }

  'Downloading tsukibito'
  $zip = "$env:TEMP\tsukibito.zip"
  Invoke-WebRequest "$url/tsukibito-win32-x64.zip" -OutFile $zip -UseBasicParsing
  Remove-Folder $new
  New-Item $new -ItemType Directory | Out-Null
  # Expand-Archive takes minutes for this many files.
  & "$env:SystemRoot\System32\tar.exe" -xf $zip -C $new
  if ($LASTEXITCODE) { throw 'The download is damaged.' }
  Remove-Item $zip

  Close-App
  Remove-Folder $old
  Retry { if (Test-Path $folder) { Rename-Item $folder $old } }
  Retry { Rename-Item $new $folder }

  # Lists the app in the settings of Windows, where the user can remove it.
  $entry = New-Item "$registry\Uninstall\tsukibito" -Force
  $command = "`$remove = `$true; `$url = '$url'; irm `$url/install.ps1 | iex"
  @{
    DisplayName = 'tsukibito'
    DisplayIcon = $program
    DisplayVersion = (Get-Item $program).VersionInfo.ProductVersion
    InstallLocation = $folder
    UninstallString = "powershell.exe -NoProfile -Command `"$command`""
  }.GetEnumerator() | ForEach-Object { $entry.SetValue($_.Key, $_.Value) }

  Start-Process $program
  Remove-Folder $old
  "tsukibito is in $folder"
}
