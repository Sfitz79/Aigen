$csvPath = 'C:\Users\simon\OneDrive\PCTECHGUY\pc-builder\database\scraped\premium-catalogue.csv'
$rows = Import-Csv -Path $csvPath -Encoding UTF8
Write-Output "Row count: $($rows.Count)"

function Parse-PartsFull {
    param([string]$partsFull)
    $result = @{ Cpu = ''; Gpu = ''; Ram = ''; Storage = ''; Psu = ''; Case = ''; Motherboard = ''; Cooler = '' }
    
    $parts = $partsFull -split '\s*\|\s*'
    
    foreach ($part in $parts) {
        $part = $part.Trim()
        if (-not $part) { continue }
        
        if ($part -match '^Cpu:\s*(.*?)\s*\(GBP\s*(\d+(?:\.\d+)?)\)') {
            $result.Cpu = $Matches[1].Trim() + ' (GBP ' + $Matches[2] + ')'
        } elseif ($part -match '^Gpu:\s*(.*?)\s*\(GBP\s*(\d+(?:\.\d+)?)\)') {
            $result.Gpu = $Matches[1].Trim() + ' (GBP ' + $Matches[2] + ')'
        } elseif ($part -match '^Ram:\s*(.*?)\s*\(GBP\s*(\d+(?:\.\d+)?)\)') {
            $result.Ram = $Matches[1].Trim() + ' (GBP ' + $Matches[2] + ')'
        } elseif ($part -match '^Storage:\s*(.*?)\s*\(GBP\s*(\d+(?:\.\d+)?)\)') {
            $result.Storage = $Matches[1].Trim() + ' (GBP ' + $Matches[2] + ')'
        } elseif ($part -match '^Psu:\s*(.*?)\s*\(GBP\s*(\d+(?:\.\d+)?)\)') {
            $result.Psu = $Matches[1].Trim() + ' (GBP ' + $Matches[2] + ')'
        } elseif ($part -match '^Case:\s*(.*?)\s*\(GBP\s*(\d+(?:\.\d+)?)\)') {
            $result.Case = $Matches[1].Trim() + ' (GBP ' + $Matches[2] + ')'
        } elseif ($part -match '^Motherboard:\s*(.*?)\s*\(GBP\s*(\d+(?:\.\d+)?)\)') {
            $result.Motherboard = $Matches[1].Trim() + ' (GBP ' + $Matches[2] + ')'
        } elseif ($part -match '^Cooler:\s*(.*?)\s*\(GBP\s*(\d+(?:\.\d+)?)\)') {
            $result.Cooler = $Matches[1].Trim() + ' (GBP ' + $Matches[2] + ')'
        }
    }
    
    return $result
}

# New header with all 8 component columns
$newHeader = 'ref,usage_type,usage_label,tier,tier_label,product_name,complete_price_gbp,parts_cost_gbp,cpu,gpu,gpu_tier,ram,storage,psu,case,motherboard,cooler,component_ids,image_url,image_alt,gallery_images,shopify_handle,publish_to_shopify,featured_in_builder,notes'
Write-Output $newHeader

foreach ($row in $rows) {
    $parsed = Parse-PartsFull -partsFull $row.parts_full
    
    # CSV-escape each field
    function Escape-CsvField {
        param([string]$field)
        if ($field -match '""') {
            '"' + $field.Replace('"', '""') + '"'
        } else {
            $field
        }
    }
    
    $cpu = Escape-CsvField $parsed.Cpu
    $gpu = Escape-CsvField $parsed.Gpu
    $ram = Escape-CsvField $parsed.Ram
    $storage = Escape-CsvField $parsed.Storage
    $psu = Escape-CsvField $parsed.Psu
    $case = Escape-CsvField $parsed.Case
    $motherboard = Escape-CsvField $parsed.Motherboard
    $cooler = Escape-CsvField $parsed.Cooler
    
    $fields = @(
        $row.ref,
        $row.usage_type,
        $row.usage_label,
        $row.tier,
        $row.tier_label,
        "$($row.product_name)",
        $row.complete_price_gbp,
        $row.parts_cost_gbp,
        $cpu,
        $gpu,
        $row.gpu_tier,
        $ram,
        $storage,
        $psu,
        $case,
        $motherboard,
        $cooler,
        $row.component_ids,
        $row.image_url,
        $row.image_alt,
        $row.gallery_images,
        $row.shopify_handle,
        $row.publish_to_shopify,
        $row.featured_in_builder,
        $row.notes
    )
    
    $escaped = $fields | ForEach-Object { Escape-CsvField $_ }
    Write-Output ($escaped -join ',')
}