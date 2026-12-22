"""Builds the refunds case of the extraction check: its three sources and its hand-checked gold model.

MADE UP FOR AVALA OS: Kestrel Lane Homewares, its people and its process are invented (eval/refunds-company-facts.md).
Nothing here is read from a real company. Run from anywhere:

    python3 eval/corpus/refunds/build/make_case.py

then `node eval/corpus/hashes.ts` and paste its output into eval/corpus/cases.ts. Every excerpt in the gold is looked
up in its source; the build stops if one is not there verbatim.

Planted on purpose (README.md): the SOP and the call disagree on the approval limit (250 pounds against 200), and
Oracle NetSuite's refund API exists but is not switched on.

The handling of an exception is a step, as in ap-invoice's gold (owner, 20 December 2026): passing a marketplace
seller's request to the seller, and asking a store manager about a request outside the return window.
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / 'build'))
from caselib import fact, write_docx, write_drawio, write_json, write_transcript_txt  # noqa: E402

CASE = HERE.parent
SRC = CASE / 'sources'
SRC.mkdir(exist_ok=True)

FILES = {
    'sop': '01-SOP-CS-RF-003-customer-refunds.docx',
    'flow': '02-Refunds-AsIs.drawio',
    'call-1': '03-refunds-review-call-2026-11-24.txt',
}

MARTA, LEO, AISHA, OWEN = 'Marta Quinlan', 'Leo Brandt', 'Aisha Rahman', 'Owen Price'

# ---- the SOP -----------------------------------------------------------------------------------
sop = write_docx(SRC / FILES['sop'], 'sop', 'SOP CS-RF-003 Customer refunds (Kestrel Lane Homewares, made up)', [
    ('p', 'Made up for Avala OS: not a real company, person or procedure.'),
    ('p', 'Process owner: Marta Quinlan, Head of Customer Operations.'),
    ('h', '1 Purpose'),
    ('p', 'Every customer is refunded correctly within five working days of the item coming back.'),
    ('h', '2 Scope'),
    ('p', 'Refunds for items sold by Kestrel Lane Homewares online and in its 14 stores.'),
    ('p', 'Out of scope: card chargebacks, which the payments team handles, and refunds by marketplace sellers, who refund their own customers.'),
    ('h', '3 Rules'),
    ('b', 'An item may be returned within 30 days of delivery, or 60 days for anything bought over Christmas.'),
    ('b', 'A refund above 250 pounds needs the approval of a store manager.'),
    ('b', 'Only a store manager may make an exception to the return window.'),
    ('b', 'A customer with no receipt is given store credit.'),
    ('b', 'A damaged item gets a partial refund, unless it was damaged in delivery: then a full refund.'),
    ('h', '4 Procedure'),
    ('h', '4.1 Receive the request'),
    ('p', 'The customer service agent receives the refund request in Salesforce Service Cloud.'),
    ('h', '4.2 Check the order'),
    ('p', 'The customer service agent checks the order and the return window in Salesforce Service Cloud.'),
    ('h', '4.3 Receive the item'),
    ('p', 'The returns warehouse team receives the returned item and logs it in the Returns portal.'),
    ('h', '4.4 Inspect the item'),
    ('p', 'The returns warehouse team inspects the item and records the result in the Returns portal. A damaged item is photographed.'),
    ('h', '4.5 Approve'),
    ('p', 'A store manager approves a refund above the limit in Salesforce Service Cloud.'),
    ('h', '4.6 Refund'),
    ('p', 'The payments team refunds the payment card in Adyen. When there is no receipt, the customer service agent issues store credit in Salesforce Service Cloud instead.'),
    ('h', '4.7 Record'),
    ('p', 'The finance refunds clerk records the refund in the ledger in Oracle NetSuite.'),
    ('h', '4.8 Tell the customer'),
    ('p', 'The customer service agent tells the customer by email from Salesforce Service Cloud on the same day.'),
    ('h', '5 Exceptions'),
    ('p', 'For an item sold by a marketplace seller, the customer service agent passes the request to the seller through the Returns portal.'),
    ('p', 'For a request outside the return window, the customer service agent asks a store manager, who may make an exception.'),
    ('h', '6 Controls'),
    ('p', 'The finance refunds clerk reviews the weekly refunds report in the refunds tracker.'),
])

# ---- the flow ----------------------------------------------------------------------------------
lanes = [('lane-agent', 'Customer service agent'), ('lane-warehouse', 'Returns warehouse team'), ('lane-manager', 'Store manager'),
         ('lane-payments', 'Payments team'), ('lane-finance', 'Finance refunds clerk')]
shapes = [
    ('e-start', 'start', 'Refund requested', 'lane-agent', 0),
    ('t-request', 'task', 'Receive refund request', 'lane-agent', 1),
    ('t-check', 'task', 'Check order and return window', 'lane-agent', 2),
    ('t-receive', 'task', 'Receive returned item', 'lane-warehouse', 3),
    ('t-inspect', 'task', 'Inspect item', 'lane-warehouse', 4),
    ('g-limit', 'gateway', 'Above the approval limit?', 'lane-agent', 5),
    ('t-approve', 'task', 'Approve refund', 'lane-manager', 6),
    ('g-receipt', 'gateway', 'Receipt?', 'lane-agent', 7),
    ('t-card', 'task', 'Refund payment card', 'lane-payments', 8),
    ('t-credit', 'task', 'Issue store credit', 'lane-agent', 8),
    ('t-ledger', 'task', 'Record refund in ledger', 'lane-finance', 9),
    ('t-tell', 'task', 'Tell the customer', 'lane-agent', 10),
    ('e-end', 'end', 'Customer refunded', 'lane-agent', 11),
]
edges = [
    ('f-01', 'e-start', 't-request', ''), ('f-02', 't-request', 't-check', ''), ('f-03', 't-check', 't-receive', ''),
    ('f-04', 't-receive', 't-inspect', ''), ('f-05', 't-inspect', 'g-limit', ''), ('f-06', 'g-limit', 't-approve', 'Yes'),
    ('f-07', 'g-limit', 'g-receipt', 'No'), ('f-08', 't-approve', 'g-receipt', ''), ('f-09', 'g-receipt', 't-card', 'Yes'),
    ('f-10', 'g-receipt', 't-credit', 'No'), ('f-11', 't-card', 't-ledger', ''), ('f-12', 't-credit', 't-ledger', ''),
    ('f-13', 't-ledger', 't-tell', ''), ('f-14', 't-tell', 'e-end', ''),
]
flow = write_drawio(SRC / FILES['flow'], 'flow', 'refunds-as-is', 'Customer refunds - As-Is (Kestrel Lane Homewares, made up)', lanes, shapes, edges)

# ---- the call ----------------------------------------------------------------------------------
call = write_transcript_txt(SRC / FILES['call-1'], 'call-1', [
    'Customer refunds - review call (made up for Avala OS: not a real company, person or meeting)',
    'Tuesday 24 November 2026, 10:00-10:30 GMT (Teams)',
    'Attendees: Marta Quinlan (Head of Customer Operations), Leo Brandt (Customer service team lead), Aisha Rahman (Finance refunds clerk), Owen Price (IT, retail systems)',
], [
    ('00:00:06', MARTA, 'Thanks all. I own refunds end to end, so I want the numbers and the systems on the record today.'),
    ('00:00:20', LEO, 'We get about 1200 refund requests a week. Many more in January.'),
    ('00:00:31', LEO, 'Handling one request is about 12 minutes of an agent\'s time, if nothing goes wrong.'),
    ('00:00:44', LEO, 'Eight agents work on refunds full time.'),
    ('00:00:55', MARTA, 'The payments team owns chargebacks, by the way, so leave those out. That\'s their process, not ours.'),
    ('00:01:08', LEO, 'On approvals: anything over 200 pounds goes to the store manager. That\'s what the team does every day.'),
    ('00:01:21', MARTA, 'Yes, 200 is the limit we work to.'),
    ('00:01:30', AISHA, 'I record every refund in NetSuite, in the ledger, by hand from the Adyen report.'),
    ('00:01:44', OWEN, 'Adyen has an API, live and approved by IT for refunds.'),
    ('00:01:55', OWEN, 'Service Cloud has an API that we already use for other work, so that one can be used.'),
    ('00:02:07', OWEN, 'NetSuite has a REST API for credit memos, but it is not switched on for our account.'),
    ('00:02:20', OWEN, 'The Returns portal has no API at all. People use its screens.'),
    ('00:02:31', LEO, 'Agents are supposed to tell the customer the same day. In practice it can take a week.'),
    ('00:02:44', AISHA, 'The weekly refunds meeting is there to spot fraud early.'),
    ('00:02:55', MARTA, 'One thing nobody knows: what do we do with a refund for something bought with a gift card?'),
    ('00:03:08', LEO, 'And nobody reviews the approval limit. It has been the same for years.'),
])

ref = {'call-1': call.find, 'sop': sop.find, 'flow': flow.find}


def R(sid, excerpt):
    return ref[sid](excerpt)


def step(sid, name, desc, roles, systems, refs, task='user', rules=(), exceptions=()):
    return {'id': sid, 'name': name, 'description': desc, 'roleIds': roles, 'systemIds': systems, 'taskType': task,
            'inputs': [], 'outputs': [], 'ruleIds': list(rules), 'exceptionIds': list(exceptions), 'status': 'stated', 'sources': refs}


gold = {
    'schemaVersion': 1,
    'meta': {
        'name': 'Customer refunds (Kestrel Lane Homewares, made up)',
        # matchKeywords: how the scorer's "objective found" knows a reading's objective as this one (19 December 2026).
        'objective': {**fact('Every customer is refunded correctly within five working days of the item coming back.', 'stated',
                             R('sop', 'Every customer is refunded correctly within five working days of the item coming back.')),
                      'matchKeywords': ['refund', 'five working days']},
        'owner': fact('Marta Quinlan, Head of Customer Operations', 'stated', R('sop', 'Process owner: Marta Quinlan, Head of Customer Operations.'),
                      R('call-1', 'I own refunds end to end')),
        'scopeIn': [{'id': 'in-1', 'text': 'Refunds for items sold online and in the 14 stores', 'status': 'stated',
                     'sources': [R('sop', 'Refunds for items sold by Kestrel Lane Homewares online and in its 14 stores.')]}],
        'scopeOut': [
            {'id': 'out-1', 'text': 'Card chargebacks, handled by the payments team', 'status': 'stated',
             'sources': [R('sop', 'card chargebacks, which the payments team handles'), R('call-1', 'The payments team owns chargebacks')]},
            {'id': 'out-2', 'text': 'Refunds by marketplace sellers', 'status': 'stated', 'sources': [R('sop', 'refunds by marketplace sellers, who refund their own customers')]},
        ],
        'metrics': [
            {'id': 'm-volume', 'kind': 'volume', 'label': 'Refund requests a week', 'value': 1200, 'unit': 'requests/week', 'period': 'week', 'status': 'stated',
             'sources': [R('call-1', 'We get about 1200 refund requests a week.')]},
            {'id': 'm-aht', 'kind': 'handling_time', 'label': 'Handling time per request', 'value': 12, 'unit': 'minutes', 'appliesTo': 'process', 'status': 'stated',
             'sources': [R('call-1', "Handling one request is about 12 minutes of an agent's time")]},
            {'id': 'm-fte', 'kind': 'fte', 'label': 'Agents on refunds', 'value': 8, 'unit': 'FTE', 'status': 'stated',
             'sources': [R('call-1', 'Eight agents work on refunds full time.')]},
        ],
    },
    'roles': [
        {'id': 'r-agent', 'name': 'Customer service agent', 'kind': 'person_role', 'inScope': True, 'aliases': ['agent', 'customer service'], 'status': 'stated',
         'sources': [R('flow', 'Customer service agent')]},
        {'id': 'r-warehouse', 'name': 'Returns warehouse team', 'kind': 'team', 'inScope': True, 'aliases': ['warehouse'], 'status': 'stated',
         'sources': [R('flow', 'Returns warehouse team')]},
        {'id': 'r-manager', 'name': 'Store manager', 'kind': 'person_role', 'inScope': True, 'status': 'stated', 'sources': [R('flow', 'Store manager')]},
        {'id': 'r-payments', 'name': 'Payments team', 'kind': 'team', 'inScope': True, 'status': 'stated', 'sources': [R('flow', 'Payments team')]},
        {'id': 'r-finance', 'name': 'Finance refunds clerk', 'kind': 'person_role', 'inScope': True, 'aliases': ['finance'], 'status': 'stated',
         'sources': [R('flow', 'Finance refunds clerk')]},
        {'id': 'r-customer', 'name': 'Customer', 'kind': 'external', 'inScope': True, 'status': 'stated',
         'sources': [R('sop', 'The customer service agent tells the customer by email')]},
    ],
    'systems': [
        {'id': 'sys-salesforce', 'name': 'Salesforce Service Cloud', 'kind': 'workflow', 'inScope': True, 'aliases': ['Service Cloud', 'Salesforce'], 'status': 'stated', 'access': [
            {'method': 'api', 'operations': [], 'access': 'confirmed', 'status': 'stated',
             'sources': [R('call-1', 'Service Cloud has an API that we already use for other work, so that one can be used.')]}],
         'sources': [R('sop', 'receives the refund request in Salesforce Service Cloud')]},
        {'id': 'sys-adyen', 'name': 'Adyen', 'kind': 'portal', 'inScope': True, 'status': 'stated', 'access': [
            {'method': 'api', 'operations': ['refunds'], 'access': 'confirmed', 'status': 'stated',
             'sources': [R('call-1', 'Adyen has an API, live and approved by IT for refunds.')]}],
         'sources': [R('sop', 'The payments team refunds the payment card in Adyen.')]},
        {'id': 'sys-netsuite', 'name': 'Oracle NetSuite', 'kind': 'erp', 'inScope': True, 'aliases': ['NetSuite'], 'status': 'stated', 'access': [
            {'method': 'api', 'operations': ['credit memos'], 'access': 'reported', 'status': 'stated',
             'note': 'Exists, but not switched on for this account.',
             'sources': [R('call-1', 'NetSuite has a REST API for credit memos, but it is not switched on for our account.')]},
            {'method': 'ui', 'operations': ['record the refund in the ledger'], 'access': 'confirmed', 'status': 'stated',
             'sources': [R('call-1', 'I record every refund in NetSuite, in the ledger, by hand from the Adyen report.')]}],
         'sources': [R('sop', 'records the refund in the ledger in Oracle NetSuite')]},
        {'id': 'sys-returns', 'name': 'Returns portal', 'kind': 'portal', 'inScope': True, 'status': 'stated', 'access': [
            {'method': 'api', 'operations': [], 'access': 'confirmed_absent', 'status': 'stated',
             'sources': [R('call-1', 'The Returns portal has no API at all.')]},
            {'method': 'ui', 'operations': ['log the item', 'record the inspection'], 'access': 'confirmed', 'status': 'stated',
             'sources': [R('call-1', 'People use its screens.')]}],
         'sources': [R('sop', 'logs it in the Returns portal')]},
        {'id': 'sys-tracker', 'name': 'Refunds tracker', 'kind': 'spreadsheet', 'inScope': True, 'aliases': ['weekly refunds report'], 'status': 'stated', 'access': [],
         'sources': [R('sop', 'The finance refunds clerk reviews the weekly refunds report in the refunds tracker.')]},
    ],
    'events': [
        {'id': 'e-start', 'kind': 'start', 'name': 'Refund requested', 'status': 'stated', 'sources': [R('flow', 'Refund requested')]},
        {'id': 'e-end', 'kind': 'end', 'name': 'Customer refunded', 'status': 'stated', 'sources': [R('flow', 'Customer refunded')]},
        {'id': 'e-seller', 'kind': 'end', 'name': 'Request passed to the seller', 'status': 'inferred',
         'sources': [R('sop', 'refunds by marketplace sellers, who refund their own customers')]},
    ],
    'steps': [
        step('s-request', 'Receive the refund request', 'Receive the refund request in Salesforce Service Cloud.', ['r-agent'], ['sys-salesforce'],
             [R('sop', 'The customer service agent receives the refund request in Salesforce Service Cloud.'), R('flow', 'Receive refund request')], task='receive'),
        step('s-check', 'Check the order and the return window', 'Check the order and the return window in Salesforce Service Cloud.', ['r-agent'], ['sys-salesforce'],
             [R('sop', 'The customer service agent checks the order and the return window in Salesforce Service Cloud.'), R('flow', 'Check order and return window')],
             rules=['br-window', 'br-window-exception'], exceptions=['x-outside-window', 'x-marketplace']),
        # Exception handling, as in ap-invoice's gold (owner, 20 December 2026). The SOP names no application for asking
        # a store manager.
        step('s-seller', 'Pass the request to the seller', 'Pass the request for an item sold by a marketplace seller to the seller through the Returns portal.',
             ['r-agent'], ['sys-returns'],
             [R('sop', 'For an item sold by a marketplace seller, the customer service agent passes the request to the seller through the Returns portal.')],
             task='send', exceptions=['x-marketplace']),
        step('s-ask-manager', 'Ask a store manager', 'Ask a store manager about a request outside the return window; only a store manager may make an exception.',
             ['r-agent'], [],
             [R('sop', 'For a request outside the return window, the customer service agent asks a store manager, who may make an exception.')],
             task='manual', rules=['br-window-exception'], exceptions=['x-outside-window']),
        step('s-receive', 'Receive the returned item', 'Receive the returned item and log it in the Returns portal.', ['r-warehouse'], ['sys-returns'],
             [R('sop', 'The returns warehouse team receives the returned item and logs it in the Returns portal.'), R('flow', 'Receive returned item')], task='manual'),
        step('s-inspect', 'Inspect the item', 'Inspect the item and record the result in the Returns portal; photograph a damaged item.', ['r-warehouse'], ['sys-returns'],
             [R('sop', 'The returns warehouse team inspects the item and records the result in the Returns portal.'), R('flow', 'Inspect item')], task='manual', rules=['br-damaged']),
        step('s-approve', 'Approve a refund above the limit', 'A store manager approves a refund above the limit in Salesforce Service Cloud.', ['r-manager'], ['sys-salesforce'],
             [R('sop', 'A store manager approves a refund above the limit in Salesforce Service Cloud.'), R('flow', 'Approve refund')], rules=['br-approval']),
        step('s-card', 'Refund the payment card', 'Refund the payment card in Adyen.', ['r-payments'], ['sys-adyen'],
             [R('sop', 'The payments team refunds the payment card in Adyen.'), R('flow', 'Refund payment card')]),
        step('s-credit', 'Issue store credit', 'Issue store credit in Salesforce Service Cloud when there is no receipt.', ['r-agent'], ['sys-salesforce'],
             [R('sop', 'the customer service agent issues store credit in Salesforce Service Cloud instead'), R('flow', 'Issue store credit')], rules=['br-no-receipt']),
        step('s-ledger', 'Record the refund in the ledger', 'Record the refund in the ledger in Oracle NetSuite, by hand from the Adyen report.', ['r-finance'], ['sys-netsuite'],
             [R('sop', 'The finance refunds clerk records the refund in the ledger in Oracle NetSuite.'), R('flow', 'Record refund in ledger')]),
        step('s-tell', 'Tell the customer', 'Tell the customer by email from Salesforce Service Cloud.', ['r-agent'], ['sys-salesforce'],
             [R('sop', 'The customer service agent tells the customer by email from Salesforce Service Cloud on the same day.'), R('flow', 'Tell the customer')], task='send'),
    ],
    'gateways': [
        {'id': 'g-seller', 'type': 'exclusive', 'question': 'Sold by a marketplace seller?', 'status': 'stated',
         'sources': [R('sop', 'For an item sold by a marketplace seller')]},
        {'id': 'g-window', 'type': 'exclusive', 'question': 'Within the return window?', 'status': 'stated',
         'sources': [R('sop', 'For a request outside the return window')]},
        {'id': 'g-limit', 'type': 'exclusive', 'question': 'Above the approval limit?', 'status': 'stated', 'sources': [R('flow', 'Above the approval limit?')]},
        {'id': 'g-receipt', 'type': 'exclusive', 'question': 'Receipt?', 'status': 'stated', 'sources': [R('flow', 'Receipt?')]},
    ],
    'flows': [
        {'id': 'f-01', 'from': 'e-start', 'to': 's-request'},
        {'id': 'f-02', 'from': 's-request', 'to': 's-check'},
        {'id': 'f-03', 'from': 's-check', 'to': 'g-seller'},
        {'id': 'f-15', 'from': 'g-seller', 'to': 's-seller', 'label': 'Yes', 'isException': True},
        {'id': 'f-16', 'from': 's-seller', 'to': 'e-seller'},
        {'id': 'f-17', 'from': 'g-seller', 'to': 'g-window', 'label': 'No'},
        {'id': 'f-18', 'from': 'g-window', 'to': 's-receive', 'label': 'Yes'},
        {'id': 'f-19', 'from': 'g-window', 'to': 's-ask-manager', 'label': 'No', 'isException': True},
        {'id': 'f-20', 'from': 's-ask-manager', 'to': 's-receive', 'label': 'Exception made'},
        {'id': 'f-04', 'from': 's-receive', 'to': 's-inspect'},
        {'id': 'f-05', 'from': 's-inspect', 'to': 'g-limit'},
        {'id': 'f-06', 'from': 'g-limit', 'to': 's-approve', 'label': 'Yes'},
        {'id': 'f-07', 'from': 'g-limit', 'to': 'g-receipt', 'label': 'No'},
        {'id': 'f-08', 'from': 's-approve', 'to': 'g-receipt'},
        {'id': 'f-09', 'from': 'g-receipt', 'to': 's-card', 'label': 'Yes'},
        {'id': 'f-10', 'from': 'g-receipt', 'to': 's-credit', 'label': 'No'},
        {'id': 'f-11', 'from': 's-card', 'to': 's-ledger'},
        {'id': 'f-12', 'from': 's-credit', 'to': 's-ledger'},
        {'id': 'f-13', 'from': 's-ledger', 'to': 's-tell'},
        {'id': 'f-14', 'from': 's-tell', 'to': 'e-end'},
    ],
    'rules': [
        {'id': 'br-window', 'name': 'Return window', 'condition': 'The item is returned within 30 days of delivery, or 60 days for anything bought over Christmas',
         'action': 'The item may be refunded', 'aliases': ['30-day return window'], 'status': 'stated',
         'sources': [R('sop', 'An item may be returned within 30 days of delivery, or 60 days for anything bought over Christmas.')]},
        {'id': 'br-approval', 'name': 'Approval limit', 'condition': 'A refund above 250 pounds (the SOP; the team works to 200 pounds)',
         'action': 'A store manager approves it', 'aliases': ['store manager approval'], 'status': 'stated',
         'sources': [R('sop', 'A refund above 250 pounds needs the approval of a store manager.')]},
        {'id': 'br-window-exception', 'name': 'Exception to the return window', 'condition': 'A request is outside the return window',
         'action': 'Only a store manager may make an exception', 'status': 'stated',
         'sources': [R('sop', 'Only a store manager may make an exception to the return window.')]},
        {'id': 'br-no-receipt', 'name': 'Store credit without a receipt', 'condition': 'The customer has no receipt',
         'action': 'Give store credit', 'aliases': ['no receipt'], 'status': 'stated',
         'sources': [R('sop', 'A customer with no receipt is given store credit.')]},
        {'id': 'br-damaged', 'name': 'Damaged item', 'condition': 'The returned item is damaged',
         'action': 'Partial refund, unless it was damaged in delivery: then a full refund', 'aliases': ['partial refund'], 'status': 'stated',
         'sources': [R('sop', 'A damaged item gets a partial refund, unless it was damaged in delivery: then a full refund.')]},
    ],
    'exceptions': [
        {'id': 'x-marketplace', 'kind': 'business', 'name': 'Item sold by a marketplace seller', 'trigger': 'The item was sold by a marketplace seller',
         'stepIds': ['s-check'], 'handling': 'Pass the request to the seller through the Returns portal', 'routedToRoleId': 'r-agent', 'status': 'stated',
         'sources': [R('sop', 'For an item sold by a marketplace seller, the customer service agent passes the request to the seller through the Returns portal.')]},
        {'id': 'x-outside-window', 'kind': 'business', 'name': 'Request outside the return window', 'trigger': 'The request is outside the return window',
         'stepIds': ['s-check'], 'handling': 'Ask a store manager, who may make an exception', 'routedToRoleId': 'r-manager', 'status': 'stated',
         'sources': [R('sop', 'For a request outside the return window, the customer service agent asks a store manager, who may make an exception.')]},
    ],
    'dataObjects': [
        {'id': 'd-request', 'name': 'Refund request', 'format': 'Salesforce Service Cloud case', 'structured': True, 'status': 'inferred',
         'sources': [R('sop', 'receives the refund request in Salesforce Service Cloud')]},
        {'id': 'd-adyen-report', 'name': 'Adyen report', 'format': 'Report', 'structured': None, 'status': 'stated',
         'sources': [R('call-1', 'by hand from the Adyen report')]},
    ],
    'painPoints': [
        {'id': 'p-tell-late', 'text': 'Customers should be told the same day; in practice it can take a week.', 'stepIds': ['s-tell'], 'status': 'stated',
         'sources': [R('call-1', 'In practice it can take a week.')]},
        {'id': 'p-ledger-by-hand', 'text': 'Every refund is keyed into NetSuite by hand from the Adyen report.', 'stepIds': ['s-ledger'], 'status': 'stated',
         'sources': [R('call-1', 'I record every refund in NetSuite, in the ledger, by hand from the Adyen report.')]},
    ],
    'controls': [
        {'id': 'c-weekly', 'text': 'The finance refunds clerk reviews the weekly refunds report in the refunds tracker.', 'stepIds': [], 'ruleIds': [], 'status': 'stated',
         'sources': [R('sop', 'The finance refunds clerk reviews the weekly refunds report in the refunds tracker.')]},
    ],
    'risks': [],
    'openQuestions': [
        {'id': 'q-gift-card', 'target': {'kind': 'meta'}, 'question': 'What happens with a refund for an item bought with a gift card?',
         'whyItMatters': 'Nobody on the call knew.', 'owner': None, 'status': 'open', 'matchKeywords': ['gift card']},
        {'id': 'q-limit-review', 'target': {'kind': 'rule', 'id': 'br-approval'}, 'question': 'Who reviews the approval limit?',
         'whyItMatters': 'Nobody reviews it; it has been the same for years.', 'owner': None, 'status': 'open', 'matchKeywords': ['approval limit']},
    ],
    'conflicts': [
        {'id': 'k-01', 'target': {'kind': 'rule', 'id': 'br-approval', 'field': 'condition'},
         'summary': 'Approval limit: the SOP says a refund above 250 pounds needs a store manager; the team works to 200 pounds.',
         'values': [
             {'value': 'Above 250 pounds (SOP)', 'sources': [R('sop', 'A refund above 250 pounds needs the approval of a store manager.')]},
             {'value': 'Above 200 pounds (what the team does)', 'sources': [R('call-1', 'anything over 200 pounds goes to the store manager'), R('call-1', 'Yes, 200 is the limit we work to.')]},
         ],
         'resolution': None, 'matchKeywords': ['200', '250']},
    ],
}

write_json(CASE / 'expected.model.json', gold)
write_json(CASE / 'sources.json', FILES)
print('Built the refunds case: 3 sources and the gold.')
