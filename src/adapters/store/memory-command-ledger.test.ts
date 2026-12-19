/** CommandLedger contract against the in-memory fake. Each row gets a fresh ledger. */
import { InMemoryCommandLedger } from '../../core/ports/fakes/index.ts';
import { runCommandLedgerContract } from './command-ledger-contract.ts';

runCommandLedgerContract('memory', async () => new InMemoryCommandLedger());
