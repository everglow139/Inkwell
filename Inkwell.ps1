param([ValidateSet('dev','build','test','package')][string]$Task='dev')
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:npm_config_cache="$env:LOCALAPPDATA\npm-cache"
$env:Path="$HOME\.cargo\bin;$env:Path"
function Invoke-InkwellCommand {
  $command=$args[0]
  $parameters=$args[1..($args.Length - 1)]
  & $command @parameters
  if ($LASTEXITCODE -ne 0) { throw "Failed to execute $args" }
}
if (!(Test-Path node_modules)) { Invoke-InkwellCommand npm.cmd ci }
switch ($Task) {
  'dev' { Invoke-InkwellCommand npm.cmd run desktop }
  'build' { Invoke-InkwellCommand npm.cmd run tauri build -- --no-bundle }
  'package' { Invoke-InkwellCommand npm.cmd run package }
  'test' {
    Invoke-InkwellCommand npm.cmd run build
    Invoke-InkwellCommand npm.cmd test
    Invoke-InkwellCommand cargo test --release --manifest-path src-tauri/Cargo.toml
  }
}
