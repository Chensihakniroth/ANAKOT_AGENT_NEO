"""The update shim's browser resolver hands back a real Chromium, or nothing.

The shim is the pretty update card; it runs in a chromeless ``--app`` window of
a Chromium-family browser. Every other default browser used to return ``$null``,
which silently degraded the update UI to the bare WinForms fallback card even
with a Chromium installed right next to it. These pin the ladder: a known
ProgId resolves, an unknown one falls through to the install roots, and no
Chromium anywhere still means the honest ``$null`` (the card, not a crash).

The real function is extracted from the script through the PowerShell AST and
``Get-ItemProperty`` is shadowed in that scope, so the ProgId under test is
data rather than whatever this machine has set -- no registry writes.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

pytestmark = pytest.mark.platforms("windows")

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "desktop-update" / "windows.ps1"

_DRIVER = r"""
param([string]$Source, [string]$ProgIdValue, [string]$Root)

$ErrorActionPreference = "Stop"
$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($Source, [ref]$tokens, [ref]$errors)
if ($errors.Count -gt 0) { Write-Output "PARSEERROR"; exit 4 }

$fn = $ast.FindAll({
    param($n)
    $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $n.Name -eq 'Get-DefaultBrowserExe'
}, $true) | Select-Object -First 1
if (-not $fn) { Write-Output "MISSING"; exit 3 }
Invoke-Expression $fn.Extent.Text

# The registry is data for this test. A function beats a cmdlet in PowerShell's
# command resolution, so this shadows Get-ItemProperty inside the extracted
# function without touching the real hive.
function Get-ItemProperty {
    param([string]$Path, [string]$Name)
    if ($Path -like 'HKCU:*') {
        if ([string]::IsNullOrEmpty($ProgIdValue)) { throw "no ProgId" }
        return [pscustomobject]@{ ProgId = $ProgIdValue }
    }
    # The ProgId's own shell\open\command lookup: absent on this fake host.
    throw "not found"
}

# One install root, published through every env var the resolver probes.
$env:ProgramFiles = $Root
[Environment]::SetEnvironmentVariable('ProgramFiles(x86)', $Root, 'Process')
$env:LOCALAPPDATA = $Root

$resolved = Get-DefaultBrowserExe
if ($resolved) { Write-Output "RESULT:$resolved" } else { Write-Output "RESULT:" }
"""


def _resolve(tmp_path: Path, prog_id: str, plant: tuple[str, ...]) -> str:
    root = tmp_path / "roots"
    for relative in plant:
        exe = root / relative
        exe.parent.mkdir(parents=True, exist_ok=True)
        exe.write_bytes(b"MZ-fake")

    driver = tmp_path / "resolve.ps1"
    driver.write_text(_DRIVER, encoding="utf-8")

    powershell = shutil.which("powershell.exe")
    assert powershell, "Windows updater tests require Windows PowerShell."

    result = subprocess.run(
        [
            powershell, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
            "-File", str(driver),
            "-Source", str(SCRIPT),
            "-ProgIdValue", prog_id,
            "-Root", str(root),
        ],
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    line = next(
        (l for l in result.stdout.splitlines() if l.startswith("RESULT:")), None
    )
    assert line is not None, result.stdout + result.stderr
    return line[len("RESULT:"):].strip()


def test_brave_default_browser_resolves_to_its_executable(tmp_path: Path) -> None:
    """A Brave default used to strand the user on the fallback card."""
    brave = "BraveSoftware\\Brave-Browser\\Application\\brave.exe"
    assert _resolve(tmp_path, "BraveHTML", (brave,)) == str(tmp_path / "roots" / brave)


def test_non_chromium_default_falls_through_to_an_installed_chromium(tmp_path: Path) -> None:
    """Firefox as the default must not hide an installed Chrome."""
    chrome = "Google\\Chrome\\Application\\chrome.exe"
    assert _resolve(tmp_path, "FirefoxURL", (chrome,)) == str(tmp_path / "roots" / chrome)


def test_no_chromium_anywhere_returns_nothing(tmp_path: Path) -> None:
    """No Chromium is a plain $null: the caller draws the card, never a phantom path."""
    assert _resolve(tmp_path, "FirefoxURL", ()) == ""
