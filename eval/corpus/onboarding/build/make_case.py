"""Builds the onboarding case of the extraction check: its three sources and its hand-checked gold model.

MADE UP FOR AVALA OS: Brightmoor Engineering, its people and its process are invented. Nothing here is read from a
real company. Run from anywhere:

    python3 eval/corpus/onboarding/build/make_case.py

then `node eval/corpus/hashes.ts` and paste its output into eval/corpus/cases.ts. Every excerpt in the gold is looked
up in its source; the build stops if one is not there verbatim.

The handling of an exception is a step, as in ap-invoice's gold (owner, 20 December 2026): moving the start date when
the background check is late, and contacting a new starter who does not arrive, then disabling the accounts.
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / 'build'))
from caselib import fact, write_docx, write_json, write_md, write_vtt  # noqa: E402

CASE = HERE.parent
SRC = CASE / 'sources'
SRC.mkdir(exist_ok=True)

FILES = {
    'call-1': '01-onboarding-workshop-2026-11-18.vtt',
    'sop': '02-SOP-HR-ON-002-new-starter-onboarding.docx',
    'policy': '03-equipment-and-access-policy.md',
}

HANNAH, TOM, GRACE, SAM = 'Hannah Lindqvist', 'Tom Becker', 'Grace Okafor', 'Sam Patel'

# ---- the call: four people who interrupt and correct each other ------------------------------
call = write_vtt(SRC / FILES['call-1'], 'call-1', [
    ('00:00:04', '00:00:19', HANNAH, "Thanks for coming. I'm Hannah, HR coordinator. Tom is IT service desk lead, Grace hires for engineering, Sam runs payroll. We want to write down how onboarding really works."),
    ('00:00:20', '00:00:31', HANNAH, "It starts when the candidate signs the offer. The signed offer comes back to me and I check it in Workday."),
    ('00:00:32', '00:00:44', HANNAH, "Then I create the employee record in Workday, with the start date, the team and the manager."),
    ('00:00:45', '00:00:52', HANNAH, "After that HR raises the laptop request in ServiceNow."),
    ('00:00:53', '00:01:06', GRACE, "No, sorry, that's not right any more. I raise it. The hiring manager raises the laptop and accounts request in ServiceNow. HR stopped doing that last year."),
    ('00:01:07', '00:01:12', HANNAH, "You're right, the managers raise it now."),
    ('00:01:13', '00:01:30', TOM, "And once the request is in, the IT service desk creates the accounts in Microsoft Entra ID. Email, Teams, the engineering drive."),
    ('00:01:31', '00:01:40', HANNAH, "The accounts have to be ready two days before the start date."),
    ('00:01:41', '00:01:55', TOM, "Five working days, Hannah. We changed it in March so the laptop can be set up with the accounts on it. Not earlier than five working days, though, because of the security rule."),
    ('00:01:56', '00:02:01', HANNAH, "Five working days. Sorry, I keep saying two."),
    ('00:02:02', '00:02:20', TOM, "And we don't touch the accounts until HR tells us the background check is complete. No check, no accounts."),
    ('00:02:21', '00:02:35', HANNAH, "Facilities order the access badge through ServiceNow as well. Facilities never told us how long a badge takes to make."),
    ('00:02:36', '00:02:52', HANNAH, "I schedule the orientation meetings in the onboarding plan in Workday. HR welcome, the safety briefing, IT setup."),
    ('00:02:53', '00:03:10', SAM, "And I set up pay in the payroll system once Workday sends the new starter over. Anyone starting after the 15th is paid in the following month."),
    ('00:03:11', '00:03:25', HANNAH, "I assign the mandatory training in the Learning portal: safety, data protection and the code of conduct."),
    ('00:03:26', '00:03:42', GRACE, "On day one I welcome the new starter in person. Nothing is recorded anywhere for that."),
    ('00:03:43', '00:03:55', SAM, "Hannah, you own onboarding, don't you? You're the one who chases everybody."),
    ('00:03:56', '00:04:10', HANNAH, "I own the orientation schedule. Nobody has ever said who owns onboarding as a whole."),
    ('00:04:11', '00:04:22', GRACE, "How many people start? About twenty-five a month?"),
    ('00:04:23', '00:04:38', HANNAH, "About 25 people start each month, yes. More in September with the graduates."),
    ('00:04:39', '00:04:55', HANNAH, "From the signed offer to the first day it's about fifteen working days on average."),
    ('00:04:56', '00:05:10', HANNAH, "It's about three hours of my own time for each starter, mostly chasing."),
    ('00:05:11', '00:05:30', GRACE, "The laptop arrives late for about one starter in five. They spend the first morning with nothing to do."),
    ('00:05:31', '00:05:48', GRACE, "If someone doesn't turn up on day one I call them. If we can't reach them, IT disables the accounts after five working days."),
    ('00:05:49', '00:06:05', TOM, "What about contractors? Do they go through all this?"),
    ('00:06:06', '00:06:20', HANNAH, "Contractors... we've never agreed that. Some get accounts, some don't."),
    ('00:06:21', '00:06:35', GRACE, "The 30-day check-in is mine, but that's part of the performance process, not onboarding."),
    ('00:06:36', '00:06:52', TOM, "One more thing for the record: Workday has an API for new hires, but nobody has approved it for onboarding yet. We only use the screens."),
])

# ---- the SOP -----------------------------------------------------------------------------------
sop = write_docx(SRC / FILES['sop'], 'sop', 'SOP HR-ON-002 New starter onboarding (Brightmoor Engineering, made up)', [
    ('p', 'Made up for Avala OS: not a real company, person or procedure.'),
    ('h', '1 Purpose'),
    ('p', 'This procedure makes sure that every new starter has equipment, accounts, pay and training in place so they can work from their first day.'),
    ('h', '2 Scope'),
    ('p', 'Permanent employees joining any Brightmoor Engineering office in the United Kingdom.'),
    ('p', 'Out of scope: the 30-day check-in, which belongs to the performance process, and people leaving the company.'),
    ('h', '3 Roles'),
    ('b', 'HR coordinator: receives the signed offer, creates the employee record, schedules orientation and assigns training.'),
    ('b', 'Hiring manager: raises the laptop and accounts request and welcomes the new starter.'),
    ('b', 'IT service desk: creates the accounts.'),
    ('b', 'Facilities: orders the access badge.'),
    ('b', 'Payroll administrator: sets up pay.'),
    ('h', '4 Procedure'),
    ('h', '4.1 Receive the signed offer'),
    ('p', 'The HR coordinator receives the signed offer and checks it in Workday HCM.'),
    ('h', '4.2 Create the employee record'),
    ('p', 'The HR coordinator creates the employee record in Workday HCM with the start date, team and manager.'),
    ('h', '4.3 Request the laptop and accounts'),
    ('p', 'The hiring manager raises one request in ServiceNow for the laptop and the accounts.'),
    ('h', '4.4 Create the accounts'),
    ('p', 'The IT service desk creates the accounts in Microsoft Entra ID once HR confirms the background check is complete.'),
    ('h', '4.5 Order the access badge'),
    ('p', 'Facilities order the access badge through ServiceNow.'),
    ('h', '4.6 Schedule orientation'),
    ('p', 'The HR coordinator schedules the orientation meetings in the onboarding plan in Workday HCM.'),
    ('h', '4.7 Set up payroll'),
    ('p', 'The payroll administrator sets up pay in the payroll system. A new starter whose first day is after the 15th of the month is paid in the following month.'),
    ('h', '4.8 Assign mandatory training'),
    ('p', 'The HR coordinator assigns the mandatory training in the Learning portal.'),
    ('h', '4.9 Welcome the new starter'),
    ('p', 'The hiring manager welcomes the new starter on their first day.'),
    ('h', '5 Exceptions'),
    ('p', 'If the background check is not complete five working days before the start date, the HR coordinator moves the start date and tells the hiring manager.'),
    ('p', 'If a new starter does not arrive on the first day, the hiring manager contacts them. If they cannot be reached, the IT service desk disables the accounts after five working days.'),
])

# ---- the policy -----------------------------------------------------------------------------
policy = write_md(SRC / FILES['policy'], 'policy', [
    '# Equipment and access policy (Brightmoor Engineering, made up)',
    '',
    'Made up for Avala OS: not a real company, person or policy.',
    '',
    '## Accounts',
    '',
    '- Accounts for a new starter are created five working days before the start date, and never earlier.',
    '- No account is created until the background check is complete.',
    '',
    '## Equipment',
    '',
    '- Every new starter receives the standard laptop.',
    '- Any other model needs the approval of the hiring manager.',
])

ref = {'call-1': call.find, 'sop': sop.find, 'policy': policy.find}


def R(sid, excerpt):
    return ref[sid](excerpt)


def step(sid, name, desc, roles, systems, refs, task='user', rules=(), exceptions=()):
    return {'id': sid, 'name': name, 'description': desc, 'roleIds': roles, 'systemIds': systems, 'taskType': task,
            'inputs': [], 'outputs': [], 'ruleIds': list(rules), 'exceptionIds': list(exceptions), 'status': 'stated', 'sources': refs}


gold = {
    'schemaVersion': 1,
    'meta': {
        'name': 'Employee onboarding (Brightmoor Engineering, made up)',
        # matchKeywords: how the scorer's "objective found" knows a reading's objective as this one (19 December 2026).
        'objective': {**fact('Every new starter has equipment, accounts, pay and training in place so they can work from their first day.', 'stated',
                             R('sop', 'every new starter has equipment, accounts, pay and training in place so they can work from their first day')),
                      'matchKeywords': ['starter', 'first day']},
        'owner': {**fact(None, 'unknown', R('call-1', 'Nobody has ever said who owns onboarding as a whole.')), 'note': 'The HR coordinator owns the orientation schedule only.'},
        'scopeIn': [{'id': 'in-1', 'text': 'Permanent employees joining any UK office', 'status': 'stated',
                     'sources': [R('sop', 'Permanent employees joining any Brightmoor Engineering office in the United Kingdom.')]}],
        'scopeOut': [
            {'id': 'out-1', 'text': 'The 30-day check-in (part of the performance process)', 'status': 'stated',
             'sources': [R('sop', 'the 30-day check-in, which belongs to the performance process'), R('call-1', "that's part of the performance process, not onboarding")]},
            {'id': 'out-2', 'text': 'People leaving the company', 'status': 'stated', 'sources': [R('sop', 'people leaving the company')]},
        ],
        'metrics': [
            {'id': 'm-volume', 'kind': 'volume', 'label': 'New starters a month', 'value': 25, 'unit': 'starters/month', 'period': 'month', 'status': 'stated',
             'sources': [R('call-1', 'About 25 people start each month, yes.')]},
            {'id': 'm-cycle', 'kind': 'cycle_time', 'label': 'Signed offer to first day', 'value': 15, 'unit': 'working days', 'status': 'stated',
             'sources': [R('call-1', "From the signed offer to the first day it's about fifteen working days on average.")]},
            {'id': 'm-aht', 'kind': 'handling_time', 'label': 'HR coordinator time per starter', 'value': 3, 'unit': 'hours', 'appliesTo': 'process', 'status': 'stated',
             'sources': [R('call-1', "It's about three hours of my own time for each starter, mostly chasing.")]},
        ],
    },
    'roles': [
        {'id': 'r-hr', 'name': 'HR coordinator', 'kind': 'person_role', 'inScope': True, 'aliases': ['HR', 'HR team'], 'status': 'stated',
         'sources': [R('sop', 'HR coordinator: receives the signed offer, creates the employee record, schedules orientation and assigns training.')]},
        {'id': 'r-manager', 'name': 'Hiring manager', 'kind': 'person_role', 'inScope': True, 'aliases': ['manager', 'line manager'], 'status': 'stated',
         'sources': [R('sop', 'Hiring manager: raises the laptop and accounts request and welcomes the new starter.')]},
        {'id': 'r-it', 'name': 'IT service desk', 'kind': 'team', 'inScope': True, 'aliases': ['IT'], 'status': 'stated',
         'sources': [R('sop', 'IT service desk: creates the accounts.')]},
        {'id': 'r-facilities', 'name': 'Facilities', 'kind': 'team', 'inScope': True, 'status': 'stated',
         'sources': [R('sop', 'Facilities: orders the access badge.')]},
        {'id': 'r-payroll', 'name': 'Payroll administrator', 'kind': 'person_role', 'inScope': True, 'aliases': ['payroll'], 'status': 'stated',
         'sources': [R('sop', 'Payroll administrator: sets up pay.')]},
        {'id': 'r-starter', 'name': 'New starter', 'kind': 'external', 'inScope': True, 'aliases': ['starter', 'new joiner'], 'status': 'stated',
         'sources': [R('sop', 'welcomes the new starter on their first day')]},
    ],
    'systems': [
        {'id': 'sys-workday', 'name': 'Workday HCM', 'kind': 'erp', 'inScope': True, 'aliases': ['Workday'], 'status': 'stated', 'access': [
            {'method': 'ui', 'operations': ['check the signed offer', 'create the employee record', 'onboarding plan'], 'access': 'confirmed', 'status': 'stated',
             'sources': [R('call-1', 'Then I create the employee record in Workday'), R('call-1', 'We only use the screens.')]},
            {'method': 'api', 'operations': ['new hires'], 'access': 'reported', 'status': 'stated', 'note': 'Exists; not approved for onboarding.',
             'sources': [R('call-1', 'Workday has an API for new hires, but nobody has approved it for onboarding yet.')]}],
         'sources': [R('sop', 'creates the employee record in Workday HCM with the start date, team and manager')]},
        {'id': 'sys-servicenow', 'name': 'ServiceNow', 'kind': 'workflow', 'inScope': True, 'status': 'stated', 'access': [
            {'method': 'ui', 'operations': ['raise a request'], 'access': 'confirmed', 'status': 'stated',
             'sources': [R('call-1', 'The hiring manager raises the laptop and accounts request in ServiceNow.')]}],
         'sources': [R('sop', 'The hiring manager raises one request in ServiceNow for the laptop and the accounts.')]},
        {'id': 'sys-entra', 'name': 'Microsoft Entra ID', 'kind': 'other', 'inScope': True, 'aliases': ['Entra ID', 'Entra'], 'status': 'stated', 'access': [
            {'method': 'ui', 'operations': ['create accounts'], 'access': 'confirmed', 'status': 'stated',
             'sources': [R('call-1', 'the IT service desk creates the accounts in Microsoft Entra ID')]}],
         'sources': [R('sop', 'The IT service desk creates the accounts in Microsoft Entra ID')]},
        {'id': 'sys-payroll', 'name': 'Payroll system', 'kind': 'erp', 'inScope': True, 'aliases': ['payroll'], 'status': 'stated', 'access': [
            {'method': 'ui', 'operations': ['set up pay'], 'access': 'confirmed', 'status': 'stated',
             'sources': [R('call-1', 'I set up pay in the payroll system once Workday sends the new starter over')]}],
         'sources': [R('sop', 'The payroll administrator sets up pay in the payroll system.')]},
        {'id': 'sys-learning', 'name': 'Learning portal', 'kind': 'portal', 'inScope': True, 'status': 'stated', 'access': [
            {'method': 'ui', 'operations': ['assign training'], 'access': 'confirmed', 'status': 'stated',
             'sources': [R('call-1', 'I assign the mandatory training in the Learning portal')]}],
         'sources': [R('sop', 'The HR coordinator assigns the mandatory training in the Learning portal.')]},
    ],
    'events': [
        {'id': 'e-start', 'kind': 'start', 'name': 'Offer signed', 'status': 'stated', 'sources': [R('call-1', 'It starts when the candidate signs the offer.')]},
        {'id': 'e-end', 'kind': 'end', 'name': 'New starter welcomed', 'status': 'inferred', 'sources': [R('sop', 'The hiring manager welcomes the new starter on their first day.')]},
        {'id': 'e-moved', 'kind': 'end', 'name': 'Start date moved', 'status': 'stated',
         'sources': [R('sop', 'the HR coordinator moves the start date and tells the hiring manager')]},
        {'id': 'e-disabled', 'kind': 'end', 'name': 'Accounts disabled', 'status': 'stated',
         'sources': [R('sop', 'If they cannot be reached, the IT service desk disables the accounts after five working days.')]},
    ],
    'steps': [
        step('s-offer', 'Receive the signed offer', 'Receive the signed offer and check it in Workday HCM.', ['r-hr'], ['sys-workday'],
             [R('sop', 'The HR coordinator receives the signed offer and checks it in Workday HCM.'), R('call-1', 'The signed offer comes back to me and I check it in Workday.')], task='receive'),
        step('s-record', 'Create the employee record', 'Create the employee record in Workday HCM with the start date, team and manager.', ['r-hr'], ['sys-workday'],
             [R('sop', 'The HR coordinator creates the employee record in Workday HCM with the start date, team and manager.')]),
        step('s-request', 'Request the laptop and accounts', 'Raise one request in ServiceNow for the laptop and the accounts.', ['r-manager'], ['sys-servicenow'],
             [R('sop', 'The hiring manager raises one request in ServiceNow for the laptop and the accounts.'),
              R('call-1', 'The hiring manager raises the laptop and accounts request in ServiceNow.')], rules=['br-laptop']),
        step('s-accounts', 'Create the accounts', 'Create the accounts in Microsoft Entra ID once the background check is complete, five working days before the start date.',
             ['r-it'], ['sys-entra'],
             [R('sop', 'The IT service desk creates the accounts in Microsoft Entra ID once HR confirms the background check is complete.'),
              R('call-1', 'the IT service desk creates the accounts in Microsoft Entra ID')], rules=['br-accounts-timing', 'br-check-first'], exceptions=['x-check-late']),
        step('s-badge', 'Order the access badge', 'Order the access badge through ServiceNow.', ['r-facilities'], ['sys-servicenow'],
             [R('sop', 'Facilities order the access badge through ServiceNow.')]),
        step('s-orientation', 'Schedule the orientation meetings', 'Schedule the orientation meetings in the onboarding plan in Workday HCM.', ['r-hr'], ['sys-workday'],
             [R('sop', 'The HR coordinator schedules the orientation meetings in the onboarding plan in Workday HCM.'),
              R('call-1', 'I schedule the orientation meetings in the onboarding plan in Workday.')]),
        step('s-payroll', 'Set up payroll', 'Set up pay in the payroll system once Workday HCM sends the new starter over.', ['r-payroll'], ['sys-payroll'],
             [R('sop', 'The payroll administrator sets up pay in the payroll system.')], rules=['br-payroll-cutoff']),
        step('s-training', 'Assign the mandatory training', 'Assign the mandatory training (safety, data protection, code of conduct) in the Learning portal.', ['r-hr'], ['sys-learning'],
             [R('sop', 'The HR coordinator assigns the mandatory training in the Learning portal.'),
              R('call-1', 'I assign the mandatory training in the Learning portal: safety, data protection and the code of conduct.')]),
        step('s-welcome', 'Welcome the new starter on day one', 'Welcome the new starter in person on their first day; nothing is recorded.', ['r-manager'], [],
             [R('sop', 'The hiring manager welcomes the new starter on their first day.'), R('call-1', 'On day one I welcome the new starter in person.')],
             task='manual', exceptions=['x-no-show']),
        # Exception handling, as in ap-invoice's gold (owner, 20 December 2026). No source names an application for these
        # three.
        step('s-move', 'Move the start date', 'Move the start date when the background check is not complete five working days before it, and tell the hiring manager.',
             ['r-hr'], [],
             [R('sop', 'If the background check is not complete five working days before the start date, the HR coordinator moves the start date and tells the hiring manager.')],
             task='manual', exceptions=['x-check-late']),
        step('s-contact', 'Contact the new starter', 'Contact a new starter who does not arrive on the first day.', ['r-manager'], [],
             [R('sop', 'If a new starter does not arrive on the first day, the hiring manager contacts them.'),
              R('call-1', "If someone doesn't turn up on day one I call them.")],
             task='manual', exceptions=['x-no-show']),
        step('s-disable', 'Disable the accounts', 'Disable the accounts of a new starter who cannot be reached, after five working days.', ['r-it'], [],
             [R('sop', 'If they cannot be reached, the IT service desk disables the accounts after five working days.'),
              R('call-1', "If we can't reach them, IT disables the accounts after five working days.")],
             exceptions=['x-no-show']),
    ],
    'gateways': [
        {'id': 'g-check', 'type': 'exclusive', 'question': 'Background check complete five working days before the start?', 'status': 'stated',
         'sources': [R('sop', 'If the background check is not complete five working days before the start date')]},
        {'id': 'g-arrived', 'type': 'exclusive', 'question': 'New starter arrived on the first day?', 'status': 'stated',
         'sources': [R('sop', 'If a new starter does not arrive on the first day')]},
        {'id': 'g-reached', 'type': 'exclusive', 'question': 'New starter reached?', 'status': 'stated',
         'sources': [R('sop', 'If they cannot be reached')]},
    ],
    'flows': [
        {'id': 'f-01', 'from': 'e-start', 'to': 's-offer'},
        {'id': 'f-02', 'from': 's-offer', 'to': 's-record'},
        {'id': 'f-03', 'from': 's-record', 'to': 's-request'},
        {'id': 'f-04', 'from': 's-request', 'to': 'g-check'},
        {'id': 'f-05', 'from': 'g-check', 'to': 's-accounts', 'label': 'Yes'},
        {'id': 'f-06', 'from': 'g-check', 'to': 's-move', 'label': 'No', 'isException': True},
        {'id': 'f-13', 'from': 's-move', 'to': 'e-moved'},
        {'id': 'f-07', 'from': 's-accounts', 'to': 's-badge'},
        {'id': 'f-08', 'from': 's-badge', 'to': 's-orientation'},
        {'id': 'f-09', 'from': 's-orientation', 'to': 's-payroll'},
        {'id': 'f-10', 'from': 's-payroll', 'to': 's-training'},
        {'id': 'f-11', 'from': 's-training', 'to': 'g-arrived'},
        {'id': 'f-14', 'from': 'g-arrived', 'to': 's-welcome', 'label': 'Yes'},
        {'id': 'f-15', 'from': 'g-arrived', 'to': 's-contact', 'label': 'No', 'isException': True},
        {'id': 'f-16', 'from': 's-contact', 'to': 'g-reached'},
        {'id': 'f-17', 'from': 'g-reached', 'to': 's-welcome', 'label': 'Yes'},
        {'id': 'f-18', 'from': 'g-reached', 'to': 's-disable', 'label': 'No', 'isException': True},
        {'id': 'f-19', 'from': 's-disable', 'to': 'e-disabled'},
        {'id': 'f-12', 'from': 's-welcome', 'to': 'e-end'},
    ],
    'rules': [
        {'id': 'br-accounts-timing', 'name': 'Accounts ready five working days before the start', 'condition': 'A new starter has a start date',
         'action': 'Create the accounts five working days before the start date, never earlier', 'aliases': ['account timing'], 'status': 'stated',
         'sources': [R('policy', 'Accounts for a new starter are created five working days before the start date, and never earlier.'), R('call-1', 'Five working days, Hannah.')]},
        {'id': 'br-check-first', 'name': 'Background check before accounts', 'condition': 'The background check is not complete',
         'action': 'Create no account', 'aliases': ['no check, no accounts'], 'status': 'stated',
         'sources': [R('policy', 'No account is created until the background check is complete.'), R('call-1', 'No check, no accounts.')]},
        {'id': 'br-laptop', 'name': 'Laptop other than the standard model', 'condition': 'A laptop other than the standard model is requested',
         'action': 'The hiring manager approves it', 'aliases': ['non-standard laptop approval'], 'status': 'stated',
         'sources': [R('policy', 'Any other model needs the approval of the hiring manager.')]},
        {'id': 'br-payroll-cutoff', 'name': 'Payroll cut-off on the 15th', 'condition': "The new starter's first day is after the 15th of the month",
         'action': 'Pay them in the following month', 'aliases': ['payroll cut-off'], 'status': 'stated',
         'sources': [R('sop', 'A new starter whose first day is after the 15th of the month is paid in the following month.'),
                     R('call-1', 'Anyone starting after the 15th is paid in the following month.')]},
    ],
    'exceptions': [
        {'id': 'x-check-late', 'kind': 'business', 'name': 'Background check not complete in time', 'trigger': 'The background check is not complete five working days before the start date',
         'stepIds': ['s-accounts'], 'handling': 'The HR coordinator moves the start date and tells the hiring manager', 'routedToRoleId': 'r-hr', 'status': 'stated',
         'sources': [R('sop', 'If the background check is not complete five working days before the start date, the HR coordinator moves the start date and tells the hiring manager.')]},
        {'id': 'x-no-show', 'kind': 'business', 'name': 'New starter does not arrive on day one', 'trigger': 'A new starter does not arrive on the first day',
         'stepIds': ['s-welcome'], 'handling': 'The hiring manager contacts them; if they cannot be reached, IT disables the accounts after five working days',
         'routedToRoleId': 'r-manager', 'aliases': ['no-show'], 'status': 'stated',
         'sources': [R('sop', 'If a new starter does not arrive on the first day, the hiring manager contacts them.'),
                     R('call-1', "If someone doesn't turn up on day one I call them.")]},
    ],
    'dataObjects': [
        {'id': 'd-offer', 'name': 'Signed offer', 'format': 'Document', 'structured': False, 'status': 'stated',
         'sources': [R('call-1', 'The signed offer comes back to me')]},
        {'id': 'd-record', 'name': 'Employee record', 'format': 'Workday HCM record', 'structured': True, 'status': 'stated',
         'sources': [R('sop', 'creates the employee record in Workday HCM')]},
    ],
    'painPoints': [
        {'id': 'p-laptop-late', 'text': 'The laptop arrives late for about one starter in five, who then has nothing to do on the first morning.', 'stepIds': ['s-request', 's-accounts'],
         'status': 'stated', 'sources': [R('call-1', 'The laptop arrives late for about one starter in five.')]},
        {'id': 'p-chasing', 'text': "The HR coordinator's time goes mostly on chasing.", 'stepIds': [], 'status': 'stated',
         'sources': [R('call-1', 'mostly chasing')]},
    ],
    'controls': [
        {'id': 'c-check', 'text': 'No account is created until the background check is complete.', 'stepIds': ['s-accounts'], 'ruleIds': ['br-check-first'], 'status': 'stated',
         'sources': [R('policy', 'No account is created until the background check is complete.')]},
    ],
    'risks': [],
    'openQuestions': [
        {'id': 'q-owner', 'target': {'kind': 'meta', 'field': 'owner'}, 'question': 'Who owns onboarding as a whole?',
         'whyItMatters': 'The HR coordinator owns only the orientation schedule; nobody has said who owns the process.', 'owner': None, 'status': 'open', 'matchKeywords': ['own']},
        {'id': 'q-contractors', 'target': {'kind': 'meta'}, 'question': 'How are contractors onboarded?',
         'whyItMatters': 'Nobody has agreed it; some contractors get accounts and some do not.', 'owner': None, 'status': 'open', 'matchKeywords': ['contractor']},
        {'id': 'q-badge', 'target': {'kind': 'step', 'id': 's-badge'}, 'question': 'How long does Facilities take to make an access badge?',
         'whyItMatters': 'Facilities never said, so the badge may not be ready on day one.', 'owner': None, 'status': 'open', 'matchKeywords': ['badge']},
    ],
    'conflicts': [],
}

write_json(CASE / 'expected.model.json', gold)
write_json(CASE / 'sources.json', FILES)
print('Built the onboarding case: 3 sources and the gold.')
