brief_path = r'C:\Users\simon\OneDrive\PCTECHGUY\aigen\docs\genie-state-brief.md'
with open(brief_path, 'r', encoding='utf8') as f:
    content = f.read()

# Update neon status in brief
old_text = 'QUOTA EXHAUSTED SINCE 2026-10-17 ~18:45 UTC (re-confirmed 2026-10-19:'
new_text = 'QUOTA LIFTED 2026-10-21 after plan upgrade'

content = content.replace(old_text, new_text)

# Also remove the "Every Neon connection fails" part
old_conn = 'Every Neon connection fails with'
new_conn = 'Neon connection verified after plan upgrade'

content = content.replace(old_conn, new_conn)

with open(brief_path, 'w', encoding='utf8') as f:
    f.write(content)

print('Brief updated: Neon status changed to QUOTA LIFTED')