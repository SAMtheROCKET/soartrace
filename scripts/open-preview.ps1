# Opens the workspace-local Android emulator and guest preview APK.
$workspaceRoot = Split-Path -Parent $PSScriptRoot
$sdkRoot = Join-Path $workspaceRoot '.tools\android-sdk'
$avdHome = Join-Path $workspaceRoot '.tools\android-avd'
$apk = Join-Path $workspaceRoot '.tools\soartrace-preview.apk'
$adb = Join-Path $sdkRoot 'platform-tools\adb.exe'
$emulator = Join-Path $sdkRoot 'emulator\emulator.exe'
$package = 'com.sambitsupriyadash.soartrace'

foreach ($path in @($adb, $emulator, $apk)) {
  if (-not (Test-Path -LiteralPath $path)) {
    throw "Preview component missing: $path"
  }
}

$env:ANDROID_HOME = $sdkRoot
$env:ANDROID_SDK_ROOT = $sdkRoot
$env:ANDROID_AVD_HOME = $avdHome
$env:ANDROID_USER_HOME = Join-Path $workspaceRoot '.tools\android-user'

$devices = @(& $adb devices | Where-Object { $_ -match '^emulator-\d+\s+device$' })
if ($devices.Count -eq 0) {
  Start-Process -FilePath $emulator -ArgumentList @('-avd', 'Soartrace_Pixel_9', '-no-snapshot', '-no-audio') -WindowStyle Normal | Out-Null
}

$booted = $false
for ($attempt = 0; $attempt -lt 90; $attempt++) {
  $booted = ((& $adb -e shell getprop sys.boot_completed 2>$null) -join '').Trim() -eq '1'
  if ($booted) { break }
  Start-Sleep -Seconds 2
}
if (-not $booted) { throw 'The Android emulator did not finish booting.' }

& $adb -e install -r $apk
if ($LASTEXITCODE -ne 0) { throw 'APK installation failed.' }
& $adb -e shell monkey -p $package 1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'App launch failed.' }
Write-Output 'Soartrace is open in the Pixel 9 emulator.'
