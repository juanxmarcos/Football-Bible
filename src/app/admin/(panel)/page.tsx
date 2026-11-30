import { EntityFinder } from "../EntityFinder";

export default function AdminHome() {
  return (
    <main>
      <h1 className="display mb-1 text-3xl">Find an entity</h1>
      <p className="mb-4 text-sm text-muted">Open its grades to override one with your own value and reasoning, or its facts to correct them. Manual changes survive data refreshes.</p>
      <EntityFinder />
    </main>
  );
}
