$ErrorActionPreference = 'Stop'
$source = (Resolve-Path (Join-Path $PSScriptRoot 'src')).Path
$package = Join-Path $PSScriptRoot 'YandexWeather.gadget'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$required = @(
    'gadget.html','gadget.css','gadget.js','gadget.xml','weather-parser.js','weather-http.js','weather-settings.js','comfort.js','comfort-ring.png','settings.html','settings.css','settings.js',
    'icon.png','sunrise-dashboard.png','sunset-dashboard.png','hourly-arrows.png','refresh-night.png','yandex-weather-logo.ico','weather-ui.png','weather-motion.png',
    'yandex-weather-icons-32.png','yandex-weather-icons-64.png',
    'weather-storm-20.png','weather-storm-21.png','weather-storm-22.png',
    'comfort-heading.js','comfort-weather.png','comfort-icons.png','metric-strip.png',
    'background-night-dashboard.png','background-night-dashboard-middle.png','background-night-dashboard-bottom.png','panels-night-dashboard.png'
)
$buffer = [System.IO.MemoryStream]::new()
$archive = [System.IO.Compression.ZipArchive]::new($buffer, [System.IO.Compression.ZipArchiveMode]::Create, $true)
try {
    foreach ($name in $required) {
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $source $name), $name, [System.IO.Compression.CompressionLevel]::Optimal)
    }
} finally { $archive.Dispose() }
[System.IO.File]::WriteAllBytes($package, $buffer.ToArray())
$buffer.Dispose()
Get-Item -LiteralPath $package | Select-Object FullName, Length
