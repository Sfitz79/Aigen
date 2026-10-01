import json, io, datetime, collections

p = 'docs/genie-state.json'
with io.open(p, encoding='utf-8-sig') as f:
    d = json.load(f, object_pairs_hook=collections.OrderedDict)

now = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + 'Z'
d['sessionId'] = 'session-008k'
d['lastWritten'] = now

d['currentFocus'] = collections.OrderedDict([
    ('task', 'TOP-150 FLOOR DERIVATION - MEASURED, BAND CHANGE NOT APPLIED. The 1080p floor is now derived from publisher-recommended specs across the Steam most-played chart instead of a hand-picked gpu_tier. Binding constraint measured: GPU RX 6800 XT / RTX 3070 class (8GB), CPU i7-12700 / Ryzen 7 7800X3D class. The current tier-2 1080p gate admits an RTX 3060, which the data rejects, so the live floor is UNDER-SPECIFIED against the Boss requirement.'),
    ('project', 'pc-builder'),
    ('priority', 'critical'),
    ('notes',
     'Dataset database/scraped/steam-top150-requirements.json: 100 titles, 89 with recommended specs, 98 with any, 0 fetch failures. '
     'The Steam chart endpoint returns only 100 ranks despite count=200, so ranks 101-150 are NOT covered and were deliberately not faked from top-sellers (different metric). '
     'One top-16 title (appid 553850) has no Steam store page, so no publisher specs exist for it - a disclosed gap. '
     'Three taxonomy bugs found: RX 6800 XT is tier 5 (wrong, it is 3070 Ti class and sits with RTX 5090/4090/7900 XTX); '
     'RTX 4070 Ti SUPER is tier 3 because /RTX 4070/ has no word boundary, and it disagrees with the score table that rates it 750; '
     'RX 6700 XT (tier 3) sits above the near-equivalent RTX 3070 (tier 2). '
     'FULL EVIDENCE: pc-builder/docs/top150-floor-and-catalogue-findings.md. '
     'CanIRunIt and SystemRequirementsLabs are the SAME site (byte-identical 94564-byte responses, same Kestrel server, same /24) - one source, not two. '
     'Its HTTPS is broken (TCP accepted, transport closed mid-handshake, Chromium fails too) but HTTP works and the search API responds; no per-game requirements endpoint found, so it can supply name matching only. '
     'Price-inflation suspicion on 3070Ti/6800XT/6700XT rows was checked against PCPP and RETRACTED - our catalogue matches PCPP exactly.'),
    ('nextStep', 'Boss decision on floor re-banding (esports=t1, 1080p=t3, 1440p=t4, 4K=t5), then fix RX 6800 XT and RTX 4070 Ti SUPER as outright bugs with tests, then price a 6700XT/5800X-class build from PRODUCTION Neon to turn the spec ceiling into a GBP floor.'),
])

def task(project, text):
    return collections.OrderedDict([('project', project), ('task', text)])

d['activeTasks'] = [
    task('pc-builder', 'Re-band the resolution floors only AFTER the Boss decides: proposed esports=tier1, 1080p=tier3, 1440p=tier4, 4K=tier5. A tier-2 1080p floor admits RTX 3060/4060/RX7600/ArcA750, all of which the top-150 data rejects. This changes what we may promise at every tier, so it is a business decision, not a patch.'),
    task('pc-builder', 'Price the 6700XT/6800XT-class GPU plus Ryzen 7 5700X/5800X-class CPU build from PRODUCTION Neon (local sqlite was used for the reading only) to convert the measured spec ceiling into a defensible GBP floor.'),
    task('pc-builder', 'Add a Neon-backed picker/band regression fixture. SQLite has repeatedly passed while production-only defects shipped.'),
    task('pc-builder', 'Decide the ranks 101-150 source. Steam top-sellers yields 149 unique across start=0,50,100 but is a revenue ranking, not concurrent players, so it must never be presented as part of the same chart. Any accepted extension needs per-game metric provenance.'),
    task('pc-builder', 'Fix and safely test Vercel preview deployment before deploying cf1f587 or the image work. --prod=false previously targeted production and aliased pctechguy.app.'),
    task('pc-builder', 'Finish the PCPP image import (250 ok, 10 benign no-image failures at last check), validate remaining dimensions, add storefront placeholders, then run components:populate-image-urls as a dry-run with app.url=https://pctechguy.app before applying.'),
    task('pc-builder', 'Establish trustworthy merchant price/stock evidence. Currently 0/2708 verified, so no floor price can be called live. Start with Awin Product Data Feed/Webservice; keep price_integrity.enforce_freshness false until coverage exists.'),
    task('pc-builder', 'Rotate exposed Neon API key, Neon database password (needs a coordinated Vercel env update and redeploy) and the earlier Gemini key.'),
    task('aigen', 'Build the 12 presets (3 per tier) once floor pricing is trustworthy. No presets/build_presets/systems/system_presets table exists yet.'),
    task('aigen', 'Repair Git object integrity (missing 443598092f7ecd530fd73a269f047cf6c1951116), reconcile origin/master 94064cd vs live 3618cc0 vs local cf1f587, and resolve the four pending migrations deliberately.'),
    task('Byparr', 'Compare local endpoint changes against clean upstream c42a353; upstream a pull request only if a genuine delta remains.'),
]

d['blockers'] = [
    'Vercel preview is unsafe: --prod=false previously targeted production and aliased pctechguy.app. No local fix has been made.',
    'CanIRunIt/SystemRequirementsLabs cannot supply requirements: HTTPS is broken server-side (transport closed mid-handshake) and no per-game requirements endpoint could be found. Only the search/name API works, over HTTP.',
    'Ranks 101-150 of the top-150 promise are uncovered: the Steam chart hard-caps at 100 and the only first-party extension is a different metric.',
    'No trustworthy merchant feed selected, so production price evidence stays 0/2708 and no band price is verified against a retailer.',
    'Neon database-password rotation requires a coordinated Vercel environment update and redeploy; rotating first breaks production.',
    'Git history is broken (missing object 443598092f7ecd530fd73a269f047cf6c1951116); git fsck reports broken links.',
    'A Byparr fork/PR needs GitHub API auth if an upstream delta is confirmed; gh is not installed.',
]

d['completed'] = [
    'TOP-150 requirement capture is real: 0/100 -> 89 titles with publisher RECOMMENDED specs, 98 with any, 0 fetch failures. Seven separate bugs were making the dataset silently empty, including reading pc_requirements.recommended.minimum and then .raw when the value is a PLAIN HTML STRING, searching for a "Video Card" label when Steam writes "Graphics:", and bare strip_tags welding <li> boundaries into the word boundary the field extractor depends on.',
    'Measured the binding 1080p constraint from the data: GPU RX 6800 XT / RTX 3070 class at 8GB (set by Warhammer 40K Space Marine 2 #85, WARDOGS #5, Palworld #36), CPU i7-12700 / Ryzen 7 7800X3D class (set by Cyberpunk 2077 #45).',
    'Fixed two unambiguous taxonomy bugs in AIRecommendationService::gpuPerformanceTier: RX 6800 XT was tier 5 (sitting with RTX 5090/4090/7900 XTX) and is now tier 3, RX 6800 was tier 4 and is now tier 3, and the RTX 4070/Ti/Ti SUPER family was tier 3 via a boundary-less /RTX 4070/ and is now tier 4. Caught and reverted a self-inflicted regression that would have dropped RTX 3070 Ti from tier 3 to tier 2.',
    'Added tests/Feature/GpuTierLadderTest.php (7 tests) pinning the whole reconciled ladder, and updated the stale RTX 4070 expectation in GpuTierSpecsChipsetTest with the reason recorded. Full suite: 41 passed, 147 assertions.',
    'Established that CanIRunIt and SystemRequirementsLabs are the SAME site (byte-identical 94564-byte responses, same Kestrel server, same /24, operator named on the page) - one source, not two. Its HTTPS is broken server-side; HTTP works and the search API responds, but no per-game requirements endpoint exists, so it can supply name matching only.',
    'Established the Steam most-played chart hard-caps at 100 ranks despite count=200, and declined to fake 101-150 from top-sellers because that is a revenue ranking, not concurrent players.',
    'Confirmed the PCPP image pipeline now saves genuine high-res assets (600x600 to 1200x1200). Retracted my own "silent 256px fallback" claim after proving 38943.jpg is SHA256-identical to a .1600.jpg source that PCPP itself serves at 160x160.',
    'RETRACTED a price-inflation suspicion: 3070 Ti / 6800 XT / 6700 XT rows at GBP 640-899 looked ~2x street price, but PCPP lists the Sapphire RX 6700 XT 12 GB Pulse at GBP 899.00 and our catalogue matches it exactly.',
    'Wrote pc-builder/docs/top150-floor-and-catalogue-findings.md capturing all of the above with the evidence and the open decisions.',
]

with io.open(p, 'w', encoding='utf-8', newline='\n') as f:

    json.dump(d, f, indent=2, ensure_ascii=False)
    f.write('\n')

print('state written:', now)
print('activeTasks:', len(d['activeTasks']), ' blockers:', len(d['blockers']))

