<?php

// Live UK price evidence gathered 2026-09-28 for the entry-build SKUs.
//
// Two independent problems showed up while verifying this by hand:
//
// 1. PCPartPicker's merchant table is NOT the whole UK market. For the Ryzen 3
//    3200G, PCPP's cheapest in-stock offer was GBP 59.99 (AWD-IT) while Qual had
//    it at GBP 49.02 and eNs at GBP 61.26. So a PCPP-only refresh would leave
//    us quoting ABOVE the true market on parts Qual stocks.
//
// 2. Some very low listings are not the product they claim. A 32GB DDR4-3200
//    RGB kit appeared at GBP 74.99 and GBP 75.00, which is implausible when
//    32GB DDR5-6000 runs near GBP 400; both listings describe a 16GB module
//    (one explicitly says "Capacity: 16GB"). The correctly-priced listing at
//    GBP 164.47 is out of stock, so it cannot be used as a live price.
//
// Rule adopted: a price is only corrected to a figure we have seen offered by a
// UK retailer as available. A cheaper figure that is out of stock, or that
// belongs to a different capacity, is ignored rather than banked.
//
// php price-evidence.php [--apply]

$root = 'C:\\Users\\simon\\OneDrive\\PCTECHGUY\\pc-builder';
require $root . '/vendor/autoload.php';
$app = require $root . '/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Component;
use App\Services\PriceIntegrityService;

$apply = in_array('--apply', $argv, true);
$integrity = app(PriceIntegrityService::class);

/**
 * id => [name, catalogue price, lowest UK price seen, in stock?, verdict, source]
 */
$evidence = [
    322 => ['ARCTIC Alpine 23', 7.50, 7.50, true, 'accurate', 'Scan GBP 7.99, PCPartsUK GBP 7.50 in stock; catalogue matches the lowest'],
    98 => ['AMD Ryzen 3 3200G', 49.00, 49.02, true, 'accurate', 'Qual GBP 49.02 (87 in stock), Scan GBP 56.99, eNs GBP 61.26. NOTE PCPP cheapest was only GBP 59.99, so PCPP alone would over-quote'],
    634 => ['Gigabyte A520M K V2', 42.99, 44.99, true, 'CORRECTED', 'Catalogue GBP 42.99 is below every live UK price: PCPP merchants GBP 43.99 (+GBP 3.95 s/h), GBP 44.99 free delivery, Currys GBP 49.99, Everest GBP 50.82'],
    1790 => ['Patriot P210 512GB', 61.99, 61.99, true, 'accurate', 'PriceSpy best of 5 shops GBP 61.99 (matches); idealo GBP 66.99, hardvance GBP 87.59, Gigante GBP 81.95'],
    2213 => ['Deepcool PL750D 750W', 44.99, 38.63, true, 'accurate (conservative)', 'TWHouse GBP 38.63 in stock is cheaper than ours; Cartridge World GBP 50.44, PriceSpy GBP 57.75. We are above the cheapest, not below it'],
    2365 => ['Montech AIR 100 ARGB', 50.04, 49.99, true, 'accurate', 'Scan GBP 49.99 in stock, Amazon UK GBP 50.04 (exact match), Watercooling UK GBP 46.19 white variant'],
    1567 => ['ADATA XPG SPECTRIX D35G RGB 32GB', 205.99, null, null, 'UNVERIFIED - no change', 'Only correctly-priced UK listing is memox GBP 164.47 and it is OUT OF STOCK. GBP 74.99/75.00 listings are a 16GB module, not this 32GB kit. Catalogue figure left alone'],
];

printf("=== entry-build live price evidence ===\n");
printf("%-42s %9s %9s  %s\n", 'part', 'catalogue', 'lowest', 'verdict');
printf("%s\n", str_repeat('-', 92));

$corr = 0;
foreach ($evidence as $id => [$name, $catalogue, $lowest, $inStock, $verdict, $note]) {
    $model = Component::find($id);
    if ($model === null) {
        printf("  id %d not found\n", $id);
        continue;
    }

    printf(
        "%-42s GBP %7.2f %9s  %s\n",
        mb_substr($name, 0, 42),
        $catalogue,
        $lowest === null ? '   n/a' : number_format($lowest, 2),
        $verdict
    );
    printf("      %s\n", $note);

    // Write whenever we have an in-stock UK retailer price, even when it barely
    // moves the figure: the point is to stamp price_checked_at so the publish
    // gate stops treating a hand-verified part as stale. Entries explicitly
    // marked UNVERIFIED are left alone - we have no live evidence for them.
    if ($apply && $lowest !== null && $inStock === true && ! str_starts_with($verdict, 'UNVERIFIED')) {
        $integrity->markChecked($model, $lowest, 1);
        printf("      -> wrote GBP %.2f via markChecked()%s\n",
            $lowest,
            abs($lowest - $catalogue) > 1.0 ? '  (corrected)' : '  (stamped, price unchanged)');
        $corr++;
    }
}

printf("\n%d correction(s) written.\n", $corr);

if ($apply && $corr > 0) {
    $entry = app(App\Services\AIRecommendationService::class)
        ->build(['budget' => 150.0, 'resolution' => '1080P', 'useCase' => 'gaming']);
    printf(
        "\nentry build now GBP %s all-in  (was GBP 744.26 before the memory floor fix, GBP 786.08 after)\n",
        number_format((float) $entry['totalPrice'], 2)
    );
}
