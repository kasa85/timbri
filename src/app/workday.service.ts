import { Injectable, inject, signal } from '@angular/core';
import { WorkSettingsService } from './work-settings.service';
import { dayRules } from './work-settings';
import { appendStamp, dayKey, StampKind, Workday } from './workday';

@Injectable({ providedIn: 'root' })
export class WorkdayService {
  private readonly settings = inject(WorkSettingsService);
  readonly days = signal<Workday[]>([]);
  readonly ready = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  private readonly database = this.open();

  /** Carica lo storico locale prima di abilitare le timbrature. */
  constructor() { void this.restore(); }

  /** Crea l’unico archivio IndexedDB dell’app. */
  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('timbri', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('days', { keyPath: 'date' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  /** Legge tutte le giornate salvate e segnala eventuali problemi di accesso. */
  private async restore(): Promise<void> {
    try {
      const db = await this.database;
      const days = await new Promise<Workday[]>((resolve, reject) => {
        const request = db.transaction('days').objectStore('days').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      this.days.set(days);
      this.ready.set(true);
    } catch { this.error.set('Archivio locale non disponibile. Riapri l’app per riprovare.'); }
  }

  /** Salva un nuovo obiettivo finché la giornata non è stata conclusa. */
  async changeTarget(target: number): Promise<boolean> {
    if (!this.ready() || this.saving()) return false;
    const day = this.days().find(day => day.date === dayKey(new Date()));
    if (!day || day.stamps.at(-1)?.kind === 'finish') return false;
    this.saving.set(true);
    this.error.set('');
    try {
      await this.save(day.date, day, { ...day, target });
      return true;
    } catch (error) { this.error.set(error instanceof Error ? error.message : 'Durata non salvata. Riprova.'); return false; }
    finally { this.saving.set(false); }
  }

  /** Rimuove l’ultima timbratura o tutte quelle di oggi, conservando l’obiettivo. */
  async clearToday(reset: boolean): Promise<boolean> {
    if (!this.ready() || this.saving()) return false;
    const day = this.days().find(day => day.date === dayKey(new Date()));
    if (!day?.stamps.length) return false;
    this.saving.set(true);
    this.error.set('');
    try {
      const { mealVoucher, ...current } = day;
      await this.save(day.date, day, { ...current, stamps: reset ? [] : day.stamps.slice(0, -1) });
      return true;
    } catch (error) { this.error.set(error instanceof Error ? error.message : 'Modifica non salvata. Riprova.'); return false; }
    finally { this.saving.set(false); }
  }

  /** Importa solo giornate assenti oppure cancella lo storico in un’unica transazione. */
  async updateArchive(imported: Workday[] | null): Promise<boolean> {
    if (!this.ready() || this.saving()) return false;
    this.saving.set(true);
    this.error.set('');
    try {
      const db = await this.database;
      let updated: Workday[] = [];
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('days', 'readwrite');
        const store = transaction.objectStore('days');
        if (imported === null) store.clear();
        else {
          // Legge nel medesimo commit per non sovrascrivere dati aggiunti da un’altra scheda.
          const request = store.getAll();
          request.onsuccess = () => {
            const existing: Workday[] = request.result;
            const additions = imported.filter(day => !existing.some(item => item.date === day.date));
            additions.forEach(day => store.put(day));
            updated = [...existing, ...additions];
          };
        }
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
      this.days.set(updated);
      return true;
    } catch { this.error.set('Archivio non modificato. Operazione non riuscita: riprova.'); return false; }
    finally { this.saving.set(false); }
  }

  /** Confronta e salva nella stessa transazione, impedendo sovrascritture da schede obsolete. */
  private async save(date: string, expected: Workday | undefined, day: Workday | null): Promise<void> {
    const db = await this.database;
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('days', 'readwrite');
      const store = transaction.objectStore('days');
      const request = store.getAll();
      request.onsuccess = () => {
        const saved: Workday[] = request.result;
        const current = saved.find(item => item.date === date);
        // Una scheda non aggiornata deve rileggere la giornata prima di modificarla.
        if (JSON.stringify(current) !== JSON.stringify(expected)) {
          this.days.set(saved);
          reject(new Error('La giornata è cambiata in un’altra scheda. Controlla i dati aggiornati e riprova.'));
          return;
        }
        if (day) store.put(day);
        else store.delete(date);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    this.days.update(days => {
      const remaining = days.filter(item => item.date !== date);
      return day ? [...remaining, day] : remaining;
    });
  }

  /** Corregge gli orari, conservando i tipi delle timbrature e le regole originali. */
  updatePastDay(day: Workday, target: number, times: number[]): Promise<boolean> {
    return this.changePastDay(day, () => {
      if (!Number.isFinite(target) || target < 0 || target > 1440) {
        throw new Error('Inserisci una durata tra 0 e 1440 minuti.');
      }
      if (times.length !== day.stamps.length) throw new Error('Controlla gli orari delle timbrature.');
      const { mealVoucher, ...original } = day;
      const now = Date.now();
      return day.stamps.reduce<Workday>(
        (updated, stamp, index) => appendStamp(updated, stamp.kind, times[index], now),
        { ...original, target, stamps: [] },
      );
    });
  }

  /** Elimina soltanto la giornata confermata, dopo averne controllato la versione. */
  deletePastDay(day: Workday): Promise<boolean> {
    return this.changePastDay(day, () => null);
  }

  /** Applica una modifica allo storico e mostra eventuali errori di validazione o salvataggio. */
  private async changePastDay(day: Workday, update: () => Workday | null): Promise<boolean> {
    if (!this.ready() || this.saving() || day.date >= dayKey(new Date())) return false;
    this.saving.set(true);
    this.error.set('');
    try {
      await this.save(day.date, day, update());
      return true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Modifica non salvata. Riprova.');
      return false;
    } finally { this.saving.set(false); }
  }

  /** Pubblica la nuova giornata soltanto dopo il completamento del salvataggio. */
  async stamp(kind: StampKind, time: number, target: number, date = dayKey(new Date())): Promise<boolean> {
    if (!this.ready() || this.saving()) return false;
    this.saving.set(true);
    this.error.set('');
    try {
      const expected = this.days().find(day => day.date === date);
      if (date > dayKey(new Date())) throw new Error('Giornata non disponibile.');
      const current = expected ?? { date, target, stamps: [], rules: dayRules(this.settings.value()) };
      const day = date < dayKey(new Date()) && !current.stamps.length ? { ...current, target } : current;
      const updated = appendStamp(day, kind, time, Date.now());
      await this.save(date, expected, updated);
      return true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Salvataggio non riuscito. Riprova.');
      return false;
    } finally { this.saving.set(false); }
  }
}
