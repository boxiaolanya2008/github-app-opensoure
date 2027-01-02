import { useState, type FormEvent } from 'react';
import { matchesRepositoryQuery, type MarketplaceRepository } from '@shared/domain/extensions';
import {
  extensionSelectors,
  extensionStore,
  searchMarketplace,
  useExtensionStore,
} from '@/stores/extensionStore';

function RepositoryRow({ repository, onAdd }: { repository: MarketplaceRepository; onAdd: (repository: MarketplaceRepository) => void }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <a
          href={repository.htmlUrl}
          target="_blank"
          rel="noreferrer"
          className="truncate text-body-ui font-semibold text-link hover:underline"
        >
          {repository.fullName}
        </a>
        <p className="mt-0.5 line-clamp-2 text-body-small text-muted" data-selectable="true">
          {repository.description || 'No description provided.'}
        </p>
        <p className="mt-1 text-caption text-muted">
          ★ {repository.stars}
          {repository.topics.length > 0 ? ` · ${repository.topics.slice(0, 4).join(', ')}` : ''}
        </p>
      </div>
      <button
        type="button"
        onClick={() => onAdd(repository)}
        className="inline-flex h-7 shrink-0 items-center rounded-medium border border-default bg-button-default-rest px-2.5 text-body-small font-medium text-default hover:bg-button-default-hover"
      >
        Add extension
      </button>
    </li>
  );
}

export function MarketplaceSearch() {
  const marketplace = useExtensionStore(extensionSelectors.marketplace);
  const [query, setQuery] = useState(marketplace.query);
  const filteredItems = marketplace.items.filter((repository) => matchesRepositoryQuery(repository, query));

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void searchMarketplace(query.trim(), 1);
  };

  const handleLoadMore = () => {
    if (marketplace.status === 'loading' || !marketplace.hasMore) return;
    void searchMarketplace(marketplace.query, marketplace.page + 1);
  };

  const handleAdd = (repository: MarketplaceRepository) => {
    extensionStore.setState({
      actionError: null,
      dialog: {
        kind: 'add-entry',
        prefill: {
          name: repository.name,
          location: repository.htmlUrl,
          kind: 'remote',
          description: repository.description.slice(0, 200),
        },
      },
    });
  };

  return (
    <section className="flex flex-col gap-3" aria-labelledby="marketplace-heading">
      <div className="flex items-start justify-between gap-3 border-b border-muted pb-3">
        <div className="min-w-0 flex-1">
          <h2 id="marketplace-heading" className="text-title-small font-semibold text-default">
            GitHub marketplace
          </h2>
          <p className="mt-0.5 text-body-small text-muted">
            Search public GitHub repositories tagged for Copilot extensions. Requires a signed-in GitHub account.
          </p>
        </div>
      </div>
      <form className="flex items-center gap-2" onSubmit={handleSubmit}>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search GitHub repositories…"
          aria-label="Search GitHub repositories for extensions"
          className="h-8 min-w-0 flex-1 rounded-medium border border-default bg-default px-2.5 text-body-ui text-default"
        />
        <button
          type="submit"
          disabled={marketplace.status === 'loading'}
          className="inline-flex h-8 shrink-0 items-center rounded-medium border border-default bg-button-default-rest px-3 text-body-ui font-medium text-default hover:bg-button-default-hover disabled:opacity-60"
        >
          {marketplace.status === 'loading' ? 'Searching…' : 'Search'}
        </button>
      </form>
      {marketplace.status === 'error' && marketplace.error ? (
        <div className="flex items-center justify-between gap-2">
          <p role="alert" className="text-body-ui text-danger" data-selectable="true">
            {marketplace.error}
          </p>
          <button
            type="button"
            onClick={() => void searchMarketplace(marketplace.query, 1)}
            className="inline-flex h-7 shrink-0 items-center rounded-medium border border-default bg-button-default-rest px-2.5 text-body-small font-medium text-default hover:bg-button-default-hover"
          >
            Retry
          </button>
        </div>
      ) : null}
      {marketplace.status === 'loading' && marketplace.items.length === 0 ? (
        <p className="py-4 text-center text-body-ui text-muted">Searching GitHub…</p>
      ) : null}
      {marketplace.status === 'loaded' && marketplace.items.length === 0 ? (
        <p className="py-4 text-center text-body-ui text-muted">
          No repositories found{marketplace.query ? ` for “${marketplace.query}”` : ''}.
        </p>
      ) : null}
      {marketplace.items.length > 0 && filteredItems.length === 0 ? (
        <p className="py-4 text-center text-body-ui text-muted">No loaded repositories match “{query.trim()}”.</p>
      ) : null}
      {filteredItems.length > 0 ? (
        <ul role="list" aria-labelledby="marketplace-heading" className="divide-y divide-muted rounded-medium border border-muted">
          {filteredItems.map((repository) => (
            <RepositoryRow key={repository.id} repository={repository} onAdd={handleAdd} />
          ))}
        </ul>
      ) : null}
      {marketplace.hasMore && filteredItems.length > 0 ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={marketplace.status === 'loading'}
            className="inline-flex h-8 items-center rounded-medium border border-default bg-button-default-rest px-3 text-body-ui font-medium text-default hover:bg-button-default-hover disabled:opacity-60"
          >
            {marketplace.status === 'loading' ? 'Loading…' : 'Load more'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
