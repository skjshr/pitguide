"""One profile frame for shell modelling and photographic checks."""
import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / 'vehicles/daytona-675r-2014'
vehicle = json.loads((DATA / 'vehicle.json').read_text('utf8'))
registration = vehicle['registration']
X0, H0 = registration['rear']
XF, HF = registration['front']
if HF != H0 or XF <= X0 or vehicle['wheelbase'] <= 0:
    raise ValueError('Normalise both axles to the same horizontal line, front on the right')
UNIT_M = vehicle['wheelbase'] / (XF - X0) / 1000
