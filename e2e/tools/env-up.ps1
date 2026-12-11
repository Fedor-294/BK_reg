<#
.SYNOPSIS
  Поднимает окружение для E2E-прогонов регистрации.

.DESCRIPTION
  1. Выбирает в AmneziaVPN сервер «Сервер 1» и дожидается состояния «Подключено».
  2. Включает системный прокси 10.20.10.201:7777 (WinINET) и обновляет настройки.
  3. Проверяет доступность эмулятора SMS, сайта и account-API через прокси.

  Скрипт идемпотентен: повторный запуск не ломает уже поднятое окружение.
#>
[CmdletBinding()]
param(
  [string]$ProxyServer = '10.20.10.201:7777',
  [string]$ServerName  = 'Сервер 1',
  [string]$SmsProbeUrl = 'https://demo.1cupis.ru/emul-push-sms-notifier/last_sent_messages?phone=79885550027',
  [int]$ConnectTimeoutSeconds = 90
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

function Get-AmneziaWindow {
  $proc = Get-Process AmneziaVPN -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if (-not $proc) {
    $exe = 'C:\Program Files\AmneziaVPN\AmneziaVPN.exe'
    if (-not (Test-Path $exe)) { throw "AmneziaVPN.exe не найден: $exe" }
    Start-Process $exe | Out-Null
    $deadline = (Get-Date).AddSeconds(30)
    do {
      Start-Sleep -Milliseconds 500
      $proc = Get-Process AmneziaVPN -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    } while (-not $proc -and (Get-Date) -lt $deadline)
  }
  if (-not $proc) { throw 'Окно AmneziaVPN не появилось' }
  return [System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
}

function Find-ByAutomationId([System.Windows.Automation.AutomationElement]$Root, [string]$Suffix) {
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::AutomationIdProperty, $Suffix)
  return $Root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
}

function Get-ConnectButton([System.Windows.Automation.AutomationElement]$Root) {
  return Find-ByAutomationId $Root 'AmneziaApplication.mainWindow.tabBarStackView.connectButton'
}

function Get-ServerRadio([System.Windows.Automation.AutomationElement]$Root, [string]$Name) {
  $normalized = ($Name -replace '\s+', ' ').Trim()
  $all = $Root.FindAll(
    [System.Windows.Automation.TreeScope]::Descendants,
    (New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
      'AmneziaApplication.mainWindow.tabBarStackView.menuContentDelegate.serverRadioButton'))
  )
  foreach ($radio in $all) {
    $candidate = ($radio.Current.Name -replace '\s+', ' ').Trim()
    if ($candidate -eq $normalized -or $candidate -match '^Сервер\s*[- ]?\s*1$') { return $radio }
  }
  $names = $all | ForEach-Object { $_.Current.Name }
  throw "Сервер «$Name» не найден. Доступные: $($names -join ', ')"
}

function Select-Server([System.Windows.Automation.AutomationElement]$Root, [string]$Name) {
  $radio = Get-ServerRadio $Root $Name
  $pattern = $radio.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
  if ($pattern.Current.IsSelected) {
    Write-Host "▸ Сервер «$($radio.Current.Name)» уже выбран"
    return
  }
  $pattern.Select()
  Write-Host "▸ Выбран сервер «$($radio.Current.Name)»"
}

function Wait-Connected([System.Windows.Automation.AutomationElement]$Root, [int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $invoked = $false
  do {
    $button = Get-ConnectButton $Root
    $label = $button.Current.Name
    if ($label -eq 'Подключено') {
      Write-Host '▸ AmneziaVPN: подключено'
      return
    }
    if (-not $invoked -and $label -match 'Подключить') {
      $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
      $invoked = $true
      Write-Host '▸ Нажата кнопка подключения'
    }
    Start-Sleep -Milliseconds 1000
  } while ((Get-Date) -lt $deadline)
  throw "AmneziaVPN не подключилась за $TimeoutSeconds с (статус кнопки: «$((Get-ConnectButton $Root).Current.Name)»)"
}

function Enable-SystemProxy([string]$Server) {
  $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
  New-ItemProperty -Path $key -Name ProxyServer -PropertyType String -Value $Server -Force | Out-Null
  New-ItemProperty -Path $key -Name ProxyEnable -PropertyType DWord -Value 1 -Force | Out-Null
  New-ItemProperty -Path $key -Name ProxyOverride -PropertyType String -Value '<local>' -Force | Out-Null

  if (-not ('WinInet' -as [type])) {
    Add-Type -Namespace WinInet -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("wininet.dll", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Auto)]
public static extern bool InternetSetOption(System.IntPtr hInternet, int dwOption, System.IntPtr lpBuffer, int dwBufferLength);
'@
  }
  [void][WinInet.Native]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) # SETTINGS_CHANGED
  [void][WinInet.Native]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) # REFRESH

  $check = Get-ItemProperty -Path $key
  if ($check.ProxyEnable -ne 1 -or $check.ProxyServer -ne $Server) {
    throw "Не удалось включить системный прокси (ProxyEnable=$($check.ProxyEnable), ProxyServer=$($check.ProxyServer))"
  }
  Write-Host "▸ Системный прокси включён: $Server"
}

function Test-Probe([string]$Url, [string]$Proxy) {
  # -k: у эмулятора и account-API самоподписанный корень, как и в playwright.config (ignoreHTTPSErrors)
  $result = & curl.exe -k -sS -o NUL -w '%{http_code}' -m 40 --proxy "http://$Proxy" $Url 2>&1
  return @{ Url = $Url; Code = "$result".Trim() }
}

function Wait-Proxy([string]$Proxy, [int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    if (Test-NetConnection -ComputerName ($Proxy -split ':')[0] -Port ([int]($Proxy -split ':')[1]) -InformationLevel Quiet -WarningAction SilentlyContinue) {
      Write-Host "▸ Прокси $Proxy доступен"
      return
    }
    Start-Sleep -Seconds 2
  } while ((Get-Date) -lt $deadline)
  throw "Прокси $Proxy недоступен за $TimeoutSeconds с"
}

$root = Get-AmneziaWindow
Select-Server $root $ServerName
Wait-Connected $root $ConnectTimeoutSeconds
Enable-SystemProxy $ProxyServer
Wait-Proxy $ProxyServer 60

$probes = @(
  (Test-Probe $SmsProbeUrl $ProxyServer),
  (Test-Probe 'https://sprtbt.tech/' $ProxyServer),
  (Test-Probe 'https://account.nhm.sprtbt.tech/captcha/get' $ProxyServer)
)

$failed = $probes | Where-Object { $_.Code -notmatch '^[23]' }
foreach ($probe in $probes) { Write-Host ("  {0} → {1}" -f $probe.Url, $probe.Code) }
if ($failed) { throw "Часть эндпоинтов недоступна через прокси: $($failed.Url -join ', ')" }

Write-Host '▸ Окружение готово'
