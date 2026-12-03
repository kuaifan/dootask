<!DOCTYPE html>
<html lang="{{ app()->getLocale() }}" style="background:transparent">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no">
    <meta name="referrer" content="no-referrer">
    <title>{{ $system_alias }}</title>
    @if($style)
        <link rel="stylesheet" type="text/css" href="{{ $style }}">
    @endif
    <script>
        window.systemInfo = {
            title: "{{$system_alias}}",
            loginLogo: "",
            debug: "{{config('app.debug') ? 'yes' : 'no'}}",
            version: "{{ $version }}",
            origin: window.location.origin + "/",
            homeUrl: null,
            apiUrl: null
        };
    </script>
</head>
<body style="background:transparent">
<div id="app"></div>
<script type="module" src="{{$script}}"></script>
</body>
</html>
