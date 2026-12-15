# Offline checks of the distributed IIS rules against the migrated website.
$ErrorActionPreference='Stop'
$root=Join-Path (Split-Path $PSScriptRoot) 'site'
$base='https://tourope.co.uk'
[xml]$xml=Get-Content "$PSScriptRoot/production.web.config" -Raw
$rules=$xml.configuration.'system.webServer'.rewrite.rules.rule
function Resolve-LegacyPath([string]$path){
    $parts=$path.Split('?',2)
    foreach($rule in $rules){
        if($parts[0].Substring(1) -notmatch $rule.match.url){continue}
        $capture=[string]$Matches[1]
        $c=$rule.conditions.add
        if($c.matchType -eq 'IsFile'){
            $file=$c.input.Replace('{APPL_PHYSICAL_PATH}',"$root/").Replace('{R:1}',$capture).Replace('\','/')
            if(!(Test-Path -LiteralPath $file -PathType Leaf)){continue}
        }elseif($c -and $parts[1] -notmatch $c.pattern){continue}
        $a=$rule.action
        if($a.type -eq 'CustomResponse'){return $a.statusCode}
        if($a.redirectType -ne 'Permanent' -or $a.appendQueryString -ne 'true'){throw $rule.name}
        $url=$a.url.Replace('{R:1}',$capture)
        if($parts.Count -gt 1){$url+='?'+$parts[1]}
        return $url
    }
    return 'pass'
}
function Assert-Route($path,$expected){
    $result=Resolve-LegacyPath $path
    if($result -cne $expected){throw "$path -> $result expected $expected"}
    if($result.StartsWith($base)){
        $target=([uri]$result).AbsolutePath
        if((Resolve-LegacyPath $target) -ne 'pass'){throw "Redirect chain: $path"}
        if($target.EndsWith('/')){$target+='index.html'}
        if(!(Test-Path -LiteralPath "$root$target" -PathType Leaf)){throw "Missing $target"}
    }
}
$counts=@{}
foreach($url in Get-Content "$PSScriptRoot/data/seeds.txt"){
    $p=([uri]$url).AbsolutePath
    $expected=switch -Regex ($p){
        '^/$' {'pass';break}
        '^/index.php/(magaza|sepet|odeme|hesabim)/$' {'410';break}
        '^/index.php/' {$base+$p.Substring(10);break}
        '^/wp-content/' {$base+'/assets/'+$p.Substring(12);break}
        default {throw $p}
    }
    Assert-Route $p $expected
    $counts[($expected -replace '^https:.*','301')]++
}
$counts
foreach($item in Get-ChildItem "$root" -Recurse -Filter index.html){
    $p=$item.FullName.Substring($root.Length).Replace('\','/').Replace('index.html','')
    if($p -eq '/'){continue}
    Assert-Route $p 'pass'
    Assert-Route $p.TrimEnd('/') "$base$p"
    Assert-Route "/index.php$p" "$base$p"
}
Assert-Route '/?s=London&paged=2' "$base/search/?s=London&paged=2"
Assert-Route '/index.php/?a=1&s=V%26A' "$base/search/?a=1&s=V%26A"
Assert-Route '/index.php' "$base/"
Assert-Route '/wp-sitemap.xml' "$base/sitemap.xml"
Assert-Route '/siteyeni/wp-content/uploads/2022/11/our-fleet.pdf' "$base/our-fleet/"
Assert-Route '/index.php/contact?ref=abc' "$base/contact/?ref=abc"
Assert-Route '/wp-includes/blocks/list/style.min.css' "$base/assets/wp-includes/blocks/list/style.min.css"
foreach($p in '/mail/send.php','/index.php/missing-page/','/wp-content/missing.jpg','/search/?s=London','/index.php//example.org','/sitemap.xml'){Assert-Route $p 'pass'}
'Offline redirect checks passed'
