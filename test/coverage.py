import importlib.util
import json
import contextlib
import io
from pathlib import Path
import tempfile
import unittest

MODULE=Path(__file__).resolve().parents[1]/'tools'/'blender'/'inspection.py'
spec=importlib.util.spec_from_file_location('inspection',MODULE)
inspection=importlib.util.module_from_spec(spec)
spec.loader.exec_module(inspection)

class CoverageTests(unittest.TestCase):
    def test_left_support_is_distinct_from_the_regulator_and_the_tail_loom(self):
        ids = ['battery', 'harnessL', 'regL', 'tailLoomC', 'seatLockDetail']
        def electrical():
            audit = inspection.coverage_report({'parts':[{'id': key} for key in ids]})
            self.assertEqual(audit['unclassified_ids'], [])
            return next(g for g in audit['groups'] if g['id']=='service-electrical')
        self.assertIn('^regulatorBracketL$', electrical()['missing_required'])
        ids.append('regulatorBracketL')
        self.assertEqual(electrical()['missing_required'], [])
        self.assertEqual(inspection.identify('regulatorBracketL')['profile'], 'layout')

    def test_radiator_is_estimated_and_explicitly_unmeasured(self):
        result=inspection.identify('radiator')
        self.assertEqual(result['profile'],'installation estimate')
        self.assertIn('not measured',result['unverified'])

    def test_audit_surfaces_unclassified_and_missing_requirements(self):
        report=inspection.coverage_report({'parts':[{'id':'radiator'}, {'id':'mysteryThing'}]},root=Path(tempfile.gettempdir()))
        self.assertEqual(report['unclassified_ids'],['mysteryThing'])
        cooling=next(g for g in report['groups'] if g['id']=='engine-drive-cooling')
        self.assertIn('^(engine|drivetrain|chainL|exhaust)$',cooling['missing_required'])
        self.assertIn('radiator',cooling['assemblies'])
        self.assertTrue(cooling['missing_sources'])

    def test_classifies_battery_pad_objects(self):
        self.assertEqual(inspection.identify('padbattery-C-0')['profile'],'layout')

    def test_current_inventory_is_read_without_rebuilding(self):
        path=Path(__file__).resolve().parents[1]/'render/cycles'/'assemblies.json'
        if not path.exists():
            self.skipTest('render/cycles/assemblies.json is not present')
        source=json.loads(path.read_text(encoding='utf-8'))
        report=inspection.coverage_report(source)
        self.assertEqual(report['summary']['assemblies'],len(source['parts']))
        self.assertIn('Radiator installation is estimated',report['limitations'][2])

    def test_intake_requires_both_moulded_halves(self):
        parts=[{'id':'noseWingR','features':['ramAir']},{'id':'noseWingL'}]
        def missing():
            groups=inspection.coverage_report({'parts':parts})['groups']
            return next(g for g in groups if g['id']=='front-lighting')['missing_required']
        self.assertIn('^ramAir$',missing())
        parts[1]['features']=['ramAir']
        self.assertNotIn('^ramAir$',missing())

    def test_cli_strict_status(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp=Path(tmp)
            source=tmp/'assemblies.json'
            source.write_text(json.dumps({'parts':[{'id':'mysteryThing'}]}),encoding='utf-8')
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(inspection.run_coverage(source,strict=False,root=tmp),0)
                self.assertEqual(inspection.run_coverage(source,strict=True,root=tmp),1)

if __name__=='__main__':
    unittest.main()
