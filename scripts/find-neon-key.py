import json

state_path = r'C:\Users\simon\OneDrive\PCTECHGUY\aigen\docs\genie-state.json'

with open(state_path, 'r', encoding='utf8') as f:
    state = json.load(f)

# Print top-level keys
print('Top-level keys:', list(state.keys()))

# Search for neon in the file
for key, value in state.items():
    if 'neon' in key.lower() or 'NEON' in key.upper():
        print(f'Found: {key} = {value}')