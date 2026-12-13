"""Builds the badge-tool case of the extraction check: work that is not done today, a small tool to be built.

MADE UP FOR AVALA OS: Brightmoor Engineering, its people and its plans are invented. Nothing here is read from a real
company. The owner's first real test described a tool to be built rather than work done today, and that kind found
the most faults; this case is that kind. Run from anywhere:

    python3 eval/corpus/badge-tool/build/make_case.py

then `node eval/corpus/hashes.ts` and paste its output into eval/corpus/cases.ts. Every excerpt in the gold is looked
up in its source; the build stops if one is not there verbatim.
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / 'build'))
from caselib import fact, write_docx, write_json, write_vtt  # noqa: E402

CASE = HERE.parent
SRC = CASE / 'sources'
SRC.mkdir(exist_ok=True)

FILES = {
    'req': '01-visitor-badge-tool-requirements-note.docx',
    'call-1': '02-visitor-badge-tool-kickoff-2026-12-02.vtt',
}

NINA, OSCAR, PRIYA, DEV = 'Nina Halvorsen', 'Oscar Mbeki', 'Priya Chandran', 'Dev Ramsay'

# ---- the requirements note -------------------------------------------------------------------
req = write_docx(SRC / FILES['req'], 'req', 'Visitor badge request tool: requirements note (Brightmoor Engineering, made up)', [
    ('p', 'Made up for Avala OS: not a real company, person or project.'),
    ('h', '1 Background'),
    ('p', 'Today nobody requests visitor badges in advance. Visitors sign the paper visitor book at reception and are given a blank day badge.'),
    ('p', 'We will build a visitor badge request tool so that every visit is requested, approved where needed and recorded.'),
    ('h', '2 Owner'),
    ('p', 'Owner: Nina Halvorsen, Facilities manager. She will own the tool and the process.'),
    ('h', '3 How it will work'),
    ('h', '3.1 Request'),
    ('p', 'The host submits a visit request in the visitor badge tool at least one working day before the visit.'),
    ('h', '3.2 Review'),
    ('p', 'Reception reviews each request in the visitor badge tool.'),
    ('h', '3.3 Lab approval'),
    ('p', 'A security officer approves every visit to a lab area in the visitor badge tool.'),
    ('h', '3.4 Arrival details'),
    ('p', 'The visitor badge tool emails the visitor the arrival details.'),
    ('h', '3.5 Badge'),
    ('p', 'On arrival, reception prints the badge on the badge printer.'),
    ('h', '3.6 Safety briefing'),
    ('p', 'The visitor signs the safety briefing in the visitor badge tool before entering.'),
    ('h', '3.7 Departure'),
    ('p', 'Reception collects the badge at departure and closes the visit in the visitor badge tool.'),
    ('h', '3.8 Weekly report'),
    ('p', 'The Facilities manager reviews the weekly visitor report in the visitor badge tool.'),
    ('h', '4 Rules'),
    ('b', 'A request must be made at least one working day before the visit.'),
    ('b', 'Every visit to a lab area needs the approval of a security officer.'),
    ('b', 'A badge is valid for the day of the visit only.'),
    ('h', '5 When a visitor arrives with no request'),
    ('p', 'If a visitor arrives with no request, reception calls the host, who submits the request on the spot.'),
    ('h', '6 Documents'),
    ('p', 'The IT steering group needs a BRD and an FRD before it approves the build.'),
])

# ---- the kickoff call --------------------------------------------------------------------------
call = write_vtt(SRC / FILES['call-1'], 'call-1', [
    ('00:00:05', '00:00:16', NINA, "Thanks for joining. This is the kickoff for the visitor badge tool. I'm the Facilities manager and I'll own the tool."),
    ('00:00:17', '00:00:32', NINA, "To be clear, we don't do any of this today. Nobody requests a badge in advance; people just sign the book at the gate."),
    ('00:00:33', '00:00:45', OSCAR, "From reception's side, we see about 60 visitors a week, more around the open days."),
    ('00:00:46', '00:01:02', PRIYA, "Security only needs to approve visits to the lab areas. Everything else reception can handle."),
    ('00:01:03', '00:01:20', DEV, "What we have in mind is a small web form, and the badge printer has an API we'd like to use to print the badges."),
    ('00:01:21', '00:01:33', DEV, "The badge printer API exists, but IT hasn't checked yet that we're allowed to use it."),
    ('00:01:34', '00:01:46', OSCAR, "And if someone turns up with no request, we ring the host and they fill it in there and then."),
    ('00:01:47', '00:02:02', PRIYA, "Who keeps the blocked visitor list up to date? Nobody's decided that."),
    ('00:02:03', '00:02:15', NINA, "And we haven't agreed how long visitor records are kept."),
    ('00:02:16', '00:02:30', DEV, "For the steering group we'll need a BRD and an FRD."),
])

ref = {'req': req.find, 'call-1': call.find}


def R(sid, excerpt):
    return ref[sid](excerpt)


def step(sid, name, desc, roles, systems, refs, task='user', rules=(), exceptions=()):
    return {'id': sid, 'name': name, 'description': desc, 'roleIds': roles, 'systemIds': systems, 'taskType': task,
            'inputs': [], 'outputs': [], 'ruleIds': list(rules), 'exceptionIds': list(exceptions), 'status': 'stated', 'sources': refs}


gold = {
    'schemaVersion': 1,
    'meta': {
        'name': 'Visitor badge requests (Brightmoor Engineering, made up)',
        'objective': fact('Every visit is requested, approved where needed and recorded.', 'stated',
                          R('req', 'so that every visit is requested, approved where needed and recorded')),
        'owner': fact('Nina Halvorsen, Facilities manager', 'stated', R('req', 'Owner: Nina Halvorsen, Facilities manager.'),
                      R('call-1', "I'll own the tool.")),
        'scopeIn': [{'id': 'in-1', 'text': 'Visits to Brightmoor Engineering, requested by an employee host', 'status': 'inferred',
                     'sources': [R('req', 'The host submits a visit request in the visitor badge tool')]}],
        'scopeOut': [],
        'metrics': [
            {'id': 'm-volume', 'kind': 'volume', 'label': 'Visitors a week', 'value': 60, 'unit': 'visitors/week', 'period': 'week', 'status': 'stated',
             'sources': [R('call-1', 'we see about 60 visitors a week')]},
        ],
        # The brief, as the sources state it: the work is not done today, it is a tool to be built, the team has a
        # form and the badge printer's API in mind, and the steering group wants a BRD and an FRD.
        'brief': {
            'summary': fact('A visitor badge request tool so that every visit is requested, approved where needed and recorded.', 'stated',
                            R('req', 'We will build a visitor badge request tool so that every visit is requested, approved where needed and recorded.')),
            'doneToday': fact('no', 'stated', R('req', 'Today nobody requests visitor badges in advance.'),
                              R('call-1', "To be clear, we don't do any of this today.")),
            'kind': fact('tool', 'stated', R('req', 'We will build a visitor badge request tool')),
            'inMind': fact(['api'], 'stated', R('call-1', "the badge printer has an API we'd like to use to print the badges")),
            'building': fact('sys-tool', 'stated', R('req', 'We will build a visitor badge request tool')),
            'documents': fact(['brd', 'frd'], 'stated', R('req', 'The IT steering group needs a BRD and an FRD before it approves the build.')),
        },
    },
    'roles': [
        {'id': 'r-host', 'name': 'Host', 'kind': 'person_role', 'inScope': True, 'aliases': ['employee host'], 'status': 'stated',
         'sources': [R('req', 'The host submits a visit request in the visitor badge tool at least one working day before the visit.')]},
        {'id': 'r-reception', 'name': 'Reception', 'kind': 'team', 'inScope': True, 'aliases': ['receptionist'], 'status': 'stated',
         'sources': [R('req', 'Reception reviews each request in the visitor badge tool.')]},
        {'id': 'r-security', 'name': 'Security officer', 'kind': 'person_role', 'inScope': True, 'aliases': ['security'], 'status': 'stated',
         'sources': [R('req', 'A security officer approves every visit to a lab area in the visitor badge tool.')]},
        {'id': 'r-visitor', 'name': 'Visitor', 'kind': 'external', 'inScope': True, 'status': 'stated',
         'sources': [R('req', 'The visitor signs the safety briefing in the visitor badge tool before entering.')]},
        {'id': 'r-facilities', 'name': 'Facilities manager', 'kind': 'person_role', 'inScope': True, 'status': 'stated',
         'sources': [R('req', 'The Facilities manager reviews the weekly visitor report in the visitor badge tool.')]},
    ],
    'systems': [
        {'id': 'sys-tool', 'name': 'Visitor badge tool', 'kind': 'other', 'inScope': True, 'aliases': ['visitor badge request tool'], 'status': 'stated', 'access': [],
         'sources': [R('req', 'We will build a visitor badge request tool')]},
        {'id': 'sys-printer', 'name': 'Badge printer', 'kind': 'other', 'inScope': True, 'status': 'stated', 'access': [
            {'method': 'api', 'operations': ['print badges'], 'access': 'reported', 'status': 'stated', 'note': 'Exists; IT has not checked it may be used.',
             'sources': [R('call-1', "The badge printer API exists, but IT hasn't checked yet that we're allowed to use it.")]}],
         'sources': [R('req', 'reception prints the badge on the badge printer')]},
    ],
    'events': [
        {'id': 'e-start', 'kind': 'start', 'name': 'Visit planned', 'status': 'inferred', 'sources': [R('req', 'The host submits a visit request')]},
        {'id': 'e-end', 'kind': 'end', 'name': 'Visit closed', 'status': 'inferred', 'sources': [R('req', 'closes the visit in the visitor badge tool')]},
    ],
    'steps': [
        step('s-request', 'Submit the visit request', 'The host submits a visit request in the visitor badge tool at least one working day before the visit.', ['r-host'], ['sys-tool'],
             [R('req', 'The host submits a visit request in the visitor badge tool at least one working day before the visit.')], rules=['br-ahead'], exceptions=['x-no-request']),
        step('s-review', 'Review the request', 'Reception reviews each request in the visitor badge tool.', ['r-reception'], ['sys-tool'],
             [R('req', 'Reception reviews each request in the visitor badge tool.')]),
        step('s-approve', 'Approve a visit to a lab area', 'A security officer approves every visit to a lab area in the visitor badge tool.', ['r-security'], ['sys-tool'],
             [R('req', 'A security officer approves every visit to a lab area in the visitor badge tool.'), R('call-1', 'Security only needs to approve visits to the lab areas.')], rules=['br-lab']),
        step('s-email', 'Email the arrival details', 'The visitor badge tool emails the visitor the arrival details.', [], ['sys-tool'],
             [R('req', 'The visitor badge tool emails the visitor the arrival details.')], task='service'),
        step('s-print', 'Print the badge on arrival', 'On arrival, reception prints the badge on the badge printer.', ['r-reception'], ['sys-printer'],
             [R('req', 'On arrival, reception prints the badge on the badge printer.')], rules=['br-day']),
        step('s-brief', 'Sign the safety briefing', 'The visitor signs the safety briefing in the visitor badge tool before entering.', ['r-visitor'], ['sys-tool'],
             [R('req', 'The visitor signs the safety briefing in the visitor badge tool before entering.')]),
        step('s-depart', 'Collect the badge and close the visit', 'Reception collects the badge at departure and closes the visit in the visitor badge tool.', ['r-reception'], ['sys-tool'],
             [R('req', 'Reception collects the badge at departure and closes the visit in the visitor badge tool.')]),
        step('s-report', 'Review the weekly visitor report', 'The Facilities manager reviews the weekly visitor report in the visitor badge tool.', ['r-facilities'], ['sys-tool'],
             [R('req', 'The Facilities manager reviews the weekly visitor report in the visitor badge tool.')]),
    ],
    'gateways': [
        {'id': 'g-lab', 'type': 'exclusive', 'question': 'Visit to a lab area?', 'status': 'inferred',
         'sources': [R('req', 'A security officer approves every visit to a lab area')]},
    ],
    'flows': [
        {'id': 'f-01', 'from': 'e-start', 'to': 's-request'},
        {'id': 'f-02', 'from': 's-request', 'to': 's-review'},
        {'id': 'f-03', 'from': 's-review', 'to': 'g-lab'},
        {'id': 'f-04', 'from': 'g-lab', 'to': 's-approve', 'label': 'Yes'},
        {'id': 'f-05', 'from': 'g-lab', 'to': 's-email', 'label': 'No'},
        {'id': 'f-06', 'from': 's-approve', 'to': 's-email'},
        {'id': 'f-07', 'from': 's-email', 'to': 's-print'},
        {'id': 'f-08', 'from': 's-print', 'to': 's-brief'},
        {'id': 'f-09', 'from': 's-brief', 'to': 's-depart'},
        {'id': 'f-10', 'from': 's-depart', 'to': 's-report'},
        {'id': 'f-11', 'from': 's-report', 'to': 'e-end'},
    ],
    'rules': [
        {'id': 'br-ahead', 'name': 'One working day ahead', 'condition': 'A visit is planned', 'action': 'Request it at least one working day before the visit',
         'aliases': ['request in advance'], 'status': 'stated',
         'sources': [R('req', 'A request must be made at least one working day before the visit.')]},
        {'id': 'br-lab', 'name': 'Lab areas need security approval', 'condition': 'The visit is to a lab area', 'action': 'A security officer approves it',
         'aliases': ['lab approval'], 'status': 'stated',
         'sources': [R('req', 'Every visit to a lab area needs the approval of a security officer.')]},
        {'id': 'br-day', 'name': 'A badge is valid for one day', 'condition': 'A badge is printed', 'action': 'It is valid for the day of the visit only',
         'aliases': ['day badge'], 'status': 'stated',
         'sources': [R('req', 'A badge is valid for the day of the visit only.')]},
    ],
    'exceptions': [
        {'id': 'x-no-request', 'kind': 'business', 'name': 'Visitor arrives with no request', 'trigger': 'A visitor arrives with no request',
         'stepIds': ['s-request'], 'handling': 'Reception calls the host, who submits the request on the spot', 'routedToRoleId': 'r-host', 'status': 'stated',
         'sources': [R('req', 'If a visitor arrives with no request, reception calls the host, who submits the request on the spot.'),
                     R('call-1', 'if someone turns up with no request, we ring the host')]},
    ],
    'dataObjects': [
        {'id': 'd-request', 'name': 'Visit request', 'format': 'Visitor badge tool record', 'structured': True, 'status': 'inferred',
         'sources': [R('req', 'The host submits a visit request in the visitor badge tool')]},
    ],
    'painPoints': [],
    'controls': [
        {'id': 'c-weekly', 'text': 'The Facilities manager reviews the weekly visitor report.', 'stepIds': ['s-report'], 'ruleIds': [], 'status': 'stated',
         'sources': [R('req', 'The Facilities manager reviews the weekly visitor report in the visitor badge tool.')]},
    ],
    'risks': [],
    'openQuestions': [
        {'id': 'q-blocked', 'target': {'kind': 'meta'}, 'question': 'Who keeps the blocked visitor list up to date?',
         'whyItMatters': 'Nobody has decided it.', 'owner': None, 'status': 'open', 'matchKeywords': ['blocked']},
        {'id': 'q-retention', 'target': {'kind': 'meta'}, 'question': 'How long are visitor records kept?',
         'whyItMatters': 'Nobody has agreed it.', 'owner': None, 'status': 'open', 'matchKeywords': ['records']},
    ],
    'conflicts': [],
}

write_json(CASE / 'expected.model.json', gold)
write_json(CASE / 'sources.json', FILES)
print('Built the badge-tool case: 2 sources and the gold.')
