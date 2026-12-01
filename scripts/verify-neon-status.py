import json

state_path = r'C:\Users\simon\OneDrive\PCTECHGUY\aigen\docs\genie-state.json'

with open(state_path, 'r', encoding='utf8') as f:
    state = json.load(f)

neon_status = state.get('neon', 'NOT FOUND')
print('neon status:', neon_status)