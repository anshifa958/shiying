import json
from pathlib import Path
builtins = [{'id':p.stem,'text':p.read_text(encoding='utf-8')} for p in sorted(Path('ui/stations').glob('*.json'))]
station_script = 'window.stationFiles='+json.dumps({'builtins':builtins})
