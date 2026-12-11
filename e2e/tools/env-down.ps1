<#
.SYNOPSIS
  Возвращает системный прокси в исходное состояние (выключен).

.DESCRIPTION
  VPN-сервер не меняется: «Сервер 1» нужен и для повторных прогонов.
  Скрипт только снимает ProxyEnable и обновляет настройки WinINET.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'

New-ItemProperty -Path $key -Name ProxyEnable -PropertyType DWord -Value 0 -Force | Out-Null

if (-not ('WinInet' -as [type])) {
  Add-Type -Namespace WinInet -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("wininet.dll", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Auto)]
public static extern bool InternetSetOption(System.IntPtr hInternet, int dwOption, System.IntPtr lpBuffer, int dwBufferLength);
'@
}
[void][WinInet.Native]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0)
[void][WinInet.Native]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0)

$check = Get-ItemProperty -Path $key
if ($check.ProxyEnable -ne 0) { throw "Не удалось выключить прокси: ProxyEnable=$($check.ProxyEnable)" }
Write-Host '▸ Системный прокси выключен'
