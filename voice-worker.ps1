$ErrorActionPreference = 'Stop'
$recognizer = $null
try {
    $encoded = [Console]::ReadLine()
    $request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded)) | ConvertFrom-Json
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    Add-Type -AssemblyName System.Speech
    $recognizer = [System.Speech.Recognition.SpeechRecognitionEngine]::new()
    $recognizer.SetInputToDefaultAudioDevice()

    if ($request.mode -eq 'wake') {
        $builder = [System.Speech.Recognition.GrammarBuilder]::new()
        $builder.Culture = $recognizer.RecognizerInfo.Culture
        $builder.Append([string]$request.phrase)
        $recognizer.LoadGrammar([System.Speech.Recognition.Grammar]::new($builder))
        do {
            $result = $recognizer.Recognize([TimeSpan]::FromSeconds(10))
        } until ($null -ne $result -and $result.Confidence -ge 0.65)
        # Signal detection without returning the configured phrase.
        $text = ''
    } else {
        $recognizer.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
        $result = $recognizer.Recognize([TimeSpan]::FromSeconds(8))
        $text = if ($null -ne $result) { $result.Text } else { '' }
    }
    [Console]::WriteLine((@{ok=$true; text=$text} | ConvertTo-Json -Compress))
} catch {
    [Console]::WriteLine('{"ok":false}')
} finally {
    if ($null -ne $recognizer) { $recognizer.Dispose() }
}
