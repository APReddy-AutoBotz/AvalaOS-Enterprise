"""Shared helpers for building an extraction-check case: its source files and its hand-checked gold model.

MADE UP FOR AVALA OS: every case built with this is about a made-up company. Used by
eval/corpus/onboarding/build/make_case.py and eval/corpus/refunds/build/make_case.py.

What it guarantees:
- Every excerpt in a gold model is found verbatim (whitespace aside) in the text of its source, read the way
  eval/run.ts reads it; a missing excerpt stops the build.
- The locator of each excerpt is filled in from where it was found: timestamp and speaker in a call, section
  in an SOP, heading in a policy, shape id in a flow.
- The .docx is written with fixed dates, so building it again gives the same bytes and the same SHA-256.
"""
import html
import io
import json
import re
import zipfile
from datetime import datetime
from pathlib import Path

from docx import Document

FIXED_ZIP_TIME = (2026, 12, 10, 0, 0, 0)
FIXED_DOC_TIME = datetime(2026, 12, 10, 0, 0, 0)


def norm(s):
    return re.sub(r'\s+', ' ', s).strip()


class Source:
    """One source file: its units of text, each with the locator a passage found in it gets."""

    def __init__(self, source_id, file_name):
        self.source_id = source_id
        self.file_name = file_name
        self.units = []  # (text, locator)

    def find(self, excerpt):
        e = norm(excerpt)
        for text, locator in self.units:
            if e in norm(text):
                return {'sourceId': self.source_id, 'locator': dict(locator), 'excerpt': excerpt}
        raise SystemExit(f'Not found verbatim in {self.file_name}: {excerpt!r}')


def write_vtt(path, source_id, cues):
    """cues: (start 'HH:MM:SS', end 'HH:MM:SS', speaker, text). Returns the Source."""
    out = ['WEBVTT', '', 'NOTE Made up for Avala OS: not a real company, person or meeting.', '']
    src = Source(source_id, path.name)
    for i, (start, end, speaker, text) in enumerate(cues, 1):
        out += [str(i), f'{start}.000 --> {end}.000', f'<v {speaker}>{text}', '']
        src.units.append((text, {'timestamp': start, 'speaker': speaker}))
    path.write_text('\n'.join(out), encoding='utf-8')
    return src


def write_transcript_txt(path, source_id, header, cues):
    """A meeting exported as text: header lines, then "[HH:MM:SS] Speaker: text" cues, a blank line between."""
    src = Source(source_id, path.name)
    out = list(header) + ['']
    for ts, speaker, text in cues:
        out.append(f'[{ts}] {speaker}: {text}')
        src.units.append((text, {'timestamp': ts, 'speaker': speaker, 'lineStart': len(out)}))
        out.append('')
    path.write_text('\n'.join(out), encoding='utf-8')
    return src


def write_md(path, source_id, lines):
    """lines: Markdown lines; a line starting with '#' is a heading, which becomes the locator."""
    src = Source(source_id, path.name)
    heading = ''
    for line in lines:
        if line.startswith('#'):
            heading = line.lstrip('#').strip()
            continue
        if line.strip():
            src.units.append((line.lstrip('-* ').strip(), {'heading': heading}))
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    return src


def write_docx(path, source_id, title, blocks):
    """blocks: ('h', '6 Section title') for a numbered heading (its first word is the section), or ('p', text)
    and ('b', text) for a paragraph and a bullet under the last heading."""
    src = Source(source_id, path.name)
    doc = Document()
    cp = doc.core_properties
    cp.author = 'Avala OS eval corpus (made up)'
    cp.title = title
    cp.created = FIXED_DOC_TIME
    cp.modified = FIXED_DOC_TIME
    cp.last_modified_by = 'Avala OS eval corpus (made up)'
    cp.revision = 1
    doc.add_heading(title, level=0)
    section = ''
    for kind, text in blocks:
        if kind == 'h':
            section = text.split(' ', 1)[0]
            doc.add_heading(text, level=1 if '.' not in section else 2)
            continue
        doc.add_paragraph(text, style='List Bullet' if kind == 'b' else None)
        src.units.append((text, {'section': section}))
    buf = io.BytesIO()
    doc.save(buf)
    # The same bytes on every build: rewrite the archive with one fixed time on every entry.
    zin = zipfile.ZipFile(io.BytesIO(buf.getvalue()))
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            info = zipfile.ZipInfo(item.filename, date_time=FIXED_ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o600 << 16
            zout.writestr(info, zin.read(item.filename))
    path.write_bytes(out.getvalue())
    return src


VERTEX = {
    'lane': 'swimlane;horizontal=0;whiteSpace=wrap;html=1;startSize=40;fillColor=#dae8fc;strokeColor=#6c8ebf;fontStyle=1;swimlaneFillColor=#ffffff;',
    'task': 'rounded=1;whiteSpace=wrap;html=1;arcSize=14;fillColor=#ffffff;strokeColor=#333333;fontSize=11;',
    'gateway': 'rhombus;whiteSpace=wrap;html=1;fillColor=#fff2cc;strokeColor=#d6b656;fontSize=10;',
    'start': 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;fillColor=#d5e8d4;strokeColor=#82b366;verticalLabelPosition=bottom;verticalAlign=top;fontSize=10;',
    'end': 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;fillColor=#f8cecc;strokeColor=#b85450;strokeWidth=3;verticalLabelPosition=bottom;verticalAlign=top;fontSize=10;',
}
EDGE = 'edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=block;endFill=1;fontSize=10;'
SIZE = {'task': (140, 60), 'gateway': (90, 70), 'start': (40, 40), 'end': (40, 40)}


def write_drawio(path, source_id, diagram_id, title, lanes, shapes, edges):
    """lanes: (id, name). shapes: (id, kind, label, lane id, column). edges: (id, from, to, label or '')."""
    src = Source(source_id, path.name)
    lane_h, col_w, left = 140, 190, 70
    width = left + 60 + col_w * (1 + max(s[4] for s in shapes))
    cells = [
        '        <mxCell id="0" />',
        '        <mxCell id="1" parent="0" />',
        f'        <mxCell id="title" value="{html.escape(title, quote=True)}" style="text;html=1;fontSize=16;fontStyle=1;align=left;verticalAlign=middle;" vertex="1" parent="1"><mxGeometry x="{left}" y="8" width="900" height="30" as="geometry" /></mxCell>',
    ]
    src.units.append((title, {'shapeId': 'title'}))
    for i, (lid, name) in enumerate(lanes):
        y = 50 + i * lane_h
        cells.append(f'        <mxCell id="{lid}" value="{html.escape(name, quote=True)}" style="{VERTEX["lane"]}" vertex="1" parent="1"><mxGeometry x="{left}" y="{y}" width="{width}" height="{lane_h}" as="geometry" /></mxCell>')
        src.units.append((name, {'shapeId': lid}))
    for sid, kind, label, lane, col in shapes:
        w, h = SIZE[kind]
        # A shape is a child of its lane (the lane is how draw.io and Avala OS place it), placed inside the lane.
        x = 60 + col * col_w + (col_w - w) // 2
        y = (lane_h - h) // 2
        cells.append(f'        <mxCell id="{sid}" value="{html.escape(label, quote=True)}" style="{VERTEX[kind]}" vertex="1" parent="{lane}"><mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry" /></mxCell>')
        src.units.append((label, {'shapeId': sid}))
    for eid, a, b, label in edges:
        cells.append(f'        <mxCell id="{eid}" value="{html.escape(label, quote=True)}" style="{EDGE}" edge="1" parent="1" source="{a}" target="{b}"><mxGeometry relative="1" as="geometry" /></mxCell>')
        if label:
            src.units.append((label, {'shapeId': eid}))
    height = 50 + lane_h * len(lanes) + 40
    text = '\n'.join([
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<mxfile host="app.diagrams.net" agent="AvalaOS eval corpus (made up)" version="24.7.17">',
        f'  <diagram id="{diagram_id}" name="As-Is">',
        f'    <mxGraphModel dx="1400" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{width + 100}" pageHeight="{height}" math="0" shadow="0">',
        '      <root>',
        *cells,
        '      </root>',
        '    </mxGraphModel>',
        '  </diagram>',
        '</mxfile>',
        '',
    ])
    path.write_text(text, encoding='utf-8')
    return src


def fact(value, status, *refs):
    return {'value': value, 'status': status, 'sources': list(refs)}


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
