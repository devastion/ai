# Operations notes

- The shop runs as one Node.js process on a single small VM. Deploys restart the process.
- Customers lose their login on every deploy, because sessions live in memory. Support wants that to stop.
- About 2,000 active sessions at peak; reads far outnumber writes.
- There is no ops team. Anything that must be installed, patched and monitored separately is a cost we want to avoid.
- There are no plans to run more than one process in the next year.
