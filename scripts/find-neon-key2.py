import json

state_path = r'C:\Users\simon\OneDrive\PCTECHGUY\aigen\docs\genie-state.json'

with open(state_path, 'r', encoding='utf8') as f:
    state = json.load(f)

# Search recursively for neon
def find_neon(obj, path=""):
    if isinstance(obj, dict):
        for key, value in obj.items():
            new_path = f"{path}.{key}" if path else key
            if key.lower() == 'neon':
                print(f'Found neon at: {new_path} = {value}')
            else:
                find_neon(value, new_path)
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            find_neon(item, f"{path}[{i}]")

find_neon(state)