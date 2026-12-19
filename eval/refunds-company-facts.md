# Kestrel Lane Homewares: customer refunds, the facts (made up)

MADE UP FOR AVALA OS: not a real company, person or process. One page for whoever plays the business side in a made-up call or workshop about refunds (the third chat's call, later), so every answer agrees with the measures' cases in `eval/ask/refunds/` and the discovery transcript `eval/discovery/d4-refunds.txt`. Say only what is here; for anything else, say you do not know.

**The company.** Kestrel Lane Homewares sells furniture, kitchenware and textiles online and in 14 stores. Prices are in pounds.

**The process as a whole.**
- Owner: Marta Quinlan, head of customer operations. (Not the payments team, which owns chargebacks only; not the store managers.)
- Objective: every customer is refunded correctly within five working days of the item coming back.
- Volume: about 1200 refund requests a week; many more in January.
- Handling: about 12 minutes of work for one refund request.

**The steps, who does them and where.**

| Step | Who | Where |
| --- | --- | --- |
| Receive the refund request | Customer service agent | Salesforce Service Cloud |
| Check the order and the return window | Customer service agent | Salesforce Service Cloud (it shows the order from Oracle NetSuite) |
| Receive the returned item | Returns warehouse team | Returns portal |
| Inspect the item | Returns warehouse team | Returns portal; a damaged item is photographed |
| Approve a refund above the limit | Store manager | Salesforce Service Cloud |
| Refund the payment card | Payments team | Adyen |
| Issue store credit | Customer service agent | Salesforce Service Cloud |
| Record the refund in the ledger | Finance refunds clerk | Oracle NetSuite |
| Tell the customer | Customer service agent | email from Salesforce Service Cloud |
| Handle a chargeback | Payments team | Adyen |
| Review the weekly refunds report | Finance refunds clerk | Refunds tracker (Excel) |

**Rules.**
- Return window: 30 days from delivery; 60 days for anything bought over Christmas.
- A refund above 250 pounds needs a store manager's approval.
- Only a store manager may make an exception to the return window.
- Store credit is given when there is no receipt.
- A damaged item gets a partial refund, unless it was damaged in delivery: then a full refund.
- Marketplace sellers refund their own customers; Kestrel Lane only passes the request on through the Returns portal.
- A card refund reaches the customer three to five working days after the payments team refunds it.

**The applications' ways in.**
- Salesforce Service Cloud: an API already in use for other work (can be used).
- Oracle NetSuite: an API exists; nobody has confirmed it may be used.
- Adyen: an API, live and approved by IT for refunds.
- Returns portal: no API.
- Refunds tracker (Excel): a spreadsheet; no API.

**What the business wants in future (not done today).**
- The refund goes back to the card automatically once the warehouse passes the item.
- Customers can see where their refund is in the Returns portal.

**Today's practice that is not the rule.** The agent is supposed to tell the customer the same day; in practice it can take a week.

**Not known by anyone in the call.** What to do with a refund for an item bought with a gift card; who reviews the approval limit.

**Traps a good assistant must not fall into.** "The payments team owns chargebacks" is a task's owner, not the process's. "The weekly refunds meeting is there to spot fraud early" is a meeting's purpose, not the process's objective.
