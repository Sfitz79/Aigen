import json

state_path = r'C:\Users\simon\OneDrive\PCTECHGUY\aigen\docs\genie-state.json'

with open(state_path, 'r', encoding='utf8') as f:
    state = json.load(f)

# Update neon status in environment
state['environment']['neon'] = 'QUOTA LIFTED 2026-10-21 after plan upgrade - connection verified live, 7 documents in app_state, all bands measurable'

with open(state_path, 'w', encoding='utf8') as f:
    json.dump(state, f, indent=2)

print('State JSON updated: environment.neon = QUOTA LIFTED')