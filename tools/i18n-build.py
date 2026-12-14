#!/usr/bin/env python3
"""Builds public/i18n/ta.json (the Tamil word list used by public/aps-lang.js) from the teacher-reviewed workbook
docs/i18n/APS_Tamil_word_list_Stage1.xlsx (sheet "Word list": #, Area, English (on screen), Tamil (draft), Note,
Teacher: OK / Change, Teacher's Tamil, Comments). A row the teacher marked Change uses "Teacher's Tamil"; every other row
uses the draft Tamil. Prints how many rows were reviewed.   Usage: python3 tools/i18n-build.py [workbook] [out]"""
import json, sys, os
import openpyxl
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, 'docs', 'i18n', 'APS_Tamil_word_list_Stage1.xlsx')
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(root, 'public', 'i18n', 'ta.json')
ws = openpyxl.load_workbook(src, data_only=True)['Word list']
rows, ok, changed, seen = [], 0, 0, set()
for r in ws.iter_rows(min_row=2, values_only=True):
    en, draft, verdict, teacher = (str(r[2] or '').strip(), str(r[3] or '').strip(), str(r[5] or '').strip().lower(), str(r[6] or '').strip())
    if not en or en in seen: continue
    seen.add(en)
    ta = teacher if (verdict.startswith('change') or (teacher and not verdict.startswith('ok'))) and teacher else draft
    if verdict.startswith('ok'): ok += 1
    if teacher and ta == teacher: changed += 1
    if ta and ta != en: rows.append({'en': en, 'ta': ta})
# Admin-approved wording (docs/i18n/ta_overrides.json: [{en, ta}]) wins over the workbook and is added when missing (v0.57.10)
ovp = os.path.join(root, 'docs', 'i18n', 'ta_overrides.json')
if os.path.exists(ovp):
    for o in json.load(open(ovp, encoding='utf-8')):
        hit = [x for x in rows if x['en'] == o['en']]
        if hit: hit[0]['ta'] = o['ta']
        else: rows.append({'en': o['en'], 'ta': o['ta']})
os.makedirs(os.path.dirname(out), exist_ok=True)
json.dump(rows, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(f'{len(rows)} entries → {out}; teacher review: {ok} OK, {changed} changed, {len(seen) - ok - changed} not reviewed yet')
