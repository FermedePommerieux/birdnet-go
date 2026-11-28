import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { navigation } from '$lib/stores/navigation.svelte';
import { setBasePath, resetBasePath } from '$lib/utils/urlHelpers';
import { get } from 'svelte/store';
import { settingsStore, type OutputSettings, type SettingsFormData } from '$lib/stores/settings';

vi.mock('$lib/utils/api', async importOriginal => ({
  ...(await importOriginal<typeof import('$lib/utils/api')>()),
  api: { get: vi.fn().mockResolvedValue({}) },
}));

import MainSettingsPage from './MainSettingsPage.svelte';

const output: OutputSettings = {
  sqlite: { enabled: false, path: 'birdnet.db' },
  mysql: {
    enabled: false,
    host: 'mysql.example',
    port: '3306',
    username: 'mysqluser',
    password: 'mysqlpass',
    database: 'birdnet',
  },
  postgresql: {
    enabled: true,
    host: 'pg.example',
    port: '5432',
    username: 'pguser',
    password: 'pgpass',
    database: 'birds',
    sslMode: 'verify-full',
    sslRootCert: '/certs/ca.pem',
    sslCert: '',
    sslKey: '',
  },
};

function setOutput(value: OutputSettings) {
  settingsStore.update(state => {
    const formData: SettingsFormData = {
      ...state.formData,
      main: { name: 'TestNode' },
      output: globalThis.structuredClone(value),
    };
    return {
      ...state,
      formData,
      originalData: globalThis.structuredClone(formData),
      isLoading: false,
      isSaving: false,
    };
  });
}

describe('MainSettingsPage database settings', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    setOutput(output);
  });

  afterEach(() => cleanup());

  async function openDatabaseTab() {
    render(MainSettingsPage);
    await fireEvent.click(screen.getByRole('tab', { name: /database/i }));
  }

  it('shows PostgreSQL connection and TLS controls when it is selected', async () => {
    await openDatabaseTab();

    expect(
      screen.getByRole('combobox', { name: 'settings.main.sections.database.type.label' })
    ).toHaveTextContent('PostgreSQL');
    await waitFor(() =>
      expect(document.getElementById('postgresql-host')).toHaveValue('pg.example')
    );
    expect(document.getElementById('postgresql-ssl-root-cert')).toHaveValue('/certs/ca.pem');

    await fireEvent.change(
      screen.getByRole('textbox', {
        name: 'settings.main.sections.database.postgresql.host.label',
      }),
      {
        target: { value: 'new-pg.example' },
      }
    );
    expect(get(settingsStore).formData.output?.postgresql?.host).toBe('new-pg.example');
    expect(get(settingsStore).formData.output?.mysql.host).toBe('mysql.example');

    await fireEvent.click(
      screen.getByRole('combobox', {
        name: 'settings.main.sections.database.postgresql.sslMode.label',
      })
    );
    await fireEvent.click(screen.getByRole('option', { name: 'require' }));
    expect(get(settingsStore).formData.output?.postgresql?.sslMode).toBe('require');
  });

  it('switches engines without discarding saved connection values', async () => {
    await openDatabaseTab();
    await fireEvent.click(
      screen.getByRole('combobox', { name: 'settings.main.sections.database.type.label' })
    );
    await fireEvent.click(screen.getByRole('option', { name: /MySQL/i }));

    await waitFor(() => {
      const changed = get(settingsStore).formData.output;
      expect(changed?.mysql.enabled).toBe(true);
      expect(changed?.postgresql?.enabled).toBe(false);
      expect(changed?.sqlite.enabled).toBe(false);
      expect(changed?.postgresql?.host).toBe('pg.example');
      expect(changed?.postgresql?.password).toBe('pgpass');
    });
  });

  it('allows choosing PostgreSQL from SQLite', async () => {
    const postgresql = output.postgresql;
    if (!postgresql) throw new Error('PostgreSQL fixture is missing');
    setOutput({
      ...output,
      sqlite: { ...output.sqlite, enabled: true },
      postgresql: { ...postgresql, enabled: false },
    });
    await openDatabaseTab();
    await fireEvent.click(
      screen.getByRole('combobox', { name: 'settings.main.sections.database.type.label' })
    );
    await fireEvent.click(screen.getByRole('option', { name: /PostgreSQL/i }));

    await waitFor(() => {
      const changed = get(settingsStore).formData.output;
      expect(changed?.postgresql?.enabled).toBe(true);
      expect(changed?.sqlite.enabled).toBe(false);
      expect(changed?.mysql.enabled).toBe(false);
      expect(changed?.postgresql?.host).toBe('pg.example');
    });
  });
});

const DATABASE_TAB_URL = '/ui/settings/main?tab=database';
const STATS_MOVED_LINK_KEY = 'settings.main.sections.database.statsMoved.link';
const DATABASE_STATS_ENDPOINT = '/api/v2/system/database/stats';

describe('MainSettingsPage Database tab', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    // Shared test setup stubs window.location; tab selection and the in-app
    // link need JSDOM's history-aware location.
    Object.defineProperty(window, 'location', { value: document.location, configurable: true });
    setOutput(output);
    vi.mocked(globalThis.fetch).mockClear();
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, 'location', { value: originalLocation, configurable: true });
    resetBasePath();
  });

  it('links the note to System > Database through in-app navigation', async () => {
    setBasePath('/proxy');
    navigation.redirect(DATABASE_TAB_URL);
    const user = userEvent.setup();
    render(MainSettingsPage);

    const link = screen.getByRole('link', { name: STATS_MOVED_LINK_KEY });
    expect(link).toHaveAttribute('href', '/proxy/ui/system/database');

    await user.click(link);
    expect(navigation.currentPath).toBe('/ui/system/database');
  });

  it('does not request database statistics when the Database tab opens', () => {
    navigation.redirect(DATABASE_TAB_URL);
    render(MainSettingsPage);

    expect(document.getElementById('settings-tab-database')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    const statsCalls = vi
      .mocked(globalThis.fetch)
      .mock.calls.filter(call => String(call[0]).includes(DATABASE_STATS_ENDPOINT));
    expect(statsCalls).toHaveLength(0);
  });
});
