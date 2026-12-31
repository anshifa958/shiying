import json
from pathlib import Path
builtins = [{'id':p.stem,'text':p.read_text(encoding='utf-8')} for p in sorted(Path('ui/stations').glob('*.json'))]
station_script = 'window.stationFiles='+json.dumps({'builtins':builtins})

def simulate_trial(p,success=True):
 # These settings tests isolate storage and layout. station_trial_ui.py decodes real frames.
 assert not p.locator('#submitStation').count() and p.is_enabled('#chooseFilm')
 p.evaluate("analyzeStation=async item=>[{item,label:'fixture'}];verifyStation=async()=> '640 × 360'")
 p.click('#chooseFilm')
 assert p.is_visible('#filmPicker')
 p.evaluate("start(sample)")
 p.wait_for_selector('#trialStatus[data-state='+('ok' if success else 'error')+']')
 if success:assert '已自动添加' in p.inner_text('#trialStatus')
