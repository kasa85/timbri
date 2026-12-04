import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { IonContent, IonCard, IonCardContent, IonIcon, IonSegment, IonSegmentButton, IonLabel, IonSelect, IonSelectOption, IonButton, IonModal } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { checkmarkCircle, closeCircle, removeCircleOutline, chevronForwardOutline, timeOutline, addOutline, closeOutline } from 'ionicons/icons';
import { StampSheet } from './stamp-sheet';
import { WorkSettingsService } from './work-settings.service';
import { WorkdayService } from './workday.service';
import { dayKey, StampKind, Workday } from './workday';
import { registerDuration, registerRows, RegisterView } from './registro-data';

@Component({
  selector: 'app-registro',
  imports: [DatePipe, IonContent, IonCard, IonCardContent, IonIcon, IonSegment, IonSegmentButton, IonLabel, IonSelect, IonSelectOption, IonButton, IonModal, StampSheet],
  template: `<ion-content><main class="page register-page" aria-label="Registro presenze">
    <h1>Registro presenze</h1>
    <div class="register-toolbar">
      <ion-segment class="register-segment" aria-label="Vista del registro" [value]="view()" (ionChange)="selectView($event.detail.value)">
        <ion-segment-button value="day"><ion-label>Giorno</ion-label></ion-segment-button>
        <ion-segment-button value="week"><ion-label>Settimana</ion-label></ion-segment-button>
        <ion-segment-button value="month"><ion-label>Mese</ion-label></ion-segment-button>
      </ion-segment>
      <ion-button class="register-add-stamp" shape="round" fill="outline" aria-label="Recupera timbratura" aria-haspopup="dialog" [disabled]="!store.ready()" (click)="openRecovery()">
        <ion-icon slot="icon-only" name="add-outline" aria-hidden="true" />
      </ion-button>
    </div>
    <ion-card class="register-card"><ion-card-content>
      <header class="register-heading">
        <ion-select justify="end" aria-label="Periodo del registro" interface="popover" [disabled]="!periods().length" placeholder="Nessun periodo" [value]="selectedPeriod()" (ionChange)="selectPeriod($event.detail.value)">
          @for (period of periods(); track period.value) { <ion-select-option [value]="period.value">{{ period.label }}</ion-select-option> }
        </ion-select>
      </header>
      @if (store.error()) { <p class="register-note" role="alert">{{ store.error() }}</p> }
      @if (rows().length) {
        <table class="presence-table"><caption class="visually-hidden">Presenze, ore lavorate, buoni pasto e balance del periodo selezionato</caption>
          <thead><tr><th scope="col">Data</th><th scope="col">Giornata</th><th scope="col"><abbr title="Ore lavorate">Ore lav</abbr></th><th scope="col"><abbr title="Buoni pasto">BP</abbr></th><th scope="col">Balance</th><th scope="col"><span class="visually-hidden">Dettagli</span></th></tr></thead>
          <tbody>
            @for (row of rows(); track row.key) {
              <tr class="presence-row" [class.is-provisional]="row.provisional">
                <th scope="row">{{ row.label }}</th>
                <td><span class="day-pill">{{ view() === 'day' ? duration(row.days[0].target) : row.days.length + ' gg' }}</span></td>
                <td class="worked-value">{{ row.incomplete ? '—' : duration(row.work) }}</td>
                <td>
                  @if (view() !== 'day') { <span class="voucher-total">{{ row.vouchers }}</span> }
                  @else {
                    <ion-icon class="voucher-icon" [class.voucher-earned]="row.vouchers > 0" [class.voucher-missed]="!row.provisional && !row.vouchers && row.voucherEligible" [name]="row.provisional ? 'remove-circle-outline' : row.vouchers ? 'checkmark-circle' : row.voucherEligible ? 'close-circle' : 'remove-circle-outline'" [attr.aria-label]="row.provisional ? 'Buono pasto provvisorio' : row.vouchers ? 'Buono pasto maturato' : row.voucherEligible ? 'Buono pasto non maturato' : 'Buono pasto non previsto'" role="img" />
                  }
                </td>
                <td class="balance-value" [class.balance-positive]="row.balance > 0" [class.balance-negative]="row.balance < 0">{{ row.incomplete ? '—' : duration(row.balance, true) }}</td>
                <td><button class="register-expand" [attr.aria-label]="'Dettagli ' + row.label" [attr.aria-expanded]="expanded() === row.key" (click)="toggleDetails(row.key)"><ion-icon name="chevron-forward-outline" [class.is-expanded]="expanded() === row.key" /></button></td>
              </tr>
              @if (expanded() === row.key) {
                <tr class="register-details"><td colspan="6">
                  @for (day of row.days; track day.date) {
                    <section><strong>{{ day.date | date:'EEEE d MMMM':'':'it' }}</strong>
                      @for (stamp of day.stamps; track $index) { <p><span>{{ stampLabel(stamp.kind) }}</span><time>{{ stamp.time | date:'HH:mm' }}</time></p> }
                      @if (isIncomplete(day)) {
                        <p role="status">Giornata da completare: ore e saldo in attesa dell’uscita.</p>
                        <ion-button size="small" [disabled]="store.saving() || !store.ready()" (click)="stampSheet.open(day.date, day.target)">Completa giornata</ion-button>
                      }
                      @if (day.date <= lastPastDate()) {
                        <div class="register-day-actions">
                          <ion-button size="small" fill="outline" [disabled]="store.saving() || !store.ready()" (click)="openDayAction(day, 'edit')">Modifica</ion-button>
                          <ion-button size="small" fill="clear" color="danger" [disabled]="store.saving() || !store.ready()" (click)="openDayAction(day, 'delete')">Elimina</ion-button>
                        </div>
                      }
                    </section>
                  }
                </td></tr>
              }
            }
          </tbody>
          @if (view() !== 'day') { <tfoot><tr><th scope="row">Totale</th><td>{{ totals().days }} gg</td><td>{{ duration(totals().work) }}</td><td>{{ totals().vouchers }}</td><td [class.balance-positive]="totals().balance > 0" [class.balance-negative]="totals().balance < 0">{{ duration(totals().balance, true) }}</td><td></td></tr></tfoot> }
        </table>
      } @else {
        <div class="register-empty"><ion-icon name="time-outline" /><h2>{{ store.ready() ? 'Nessuna presenza' : 'Caricamento…' }}</h2><p>{{ view() === 'day' ? 'Le timbrature del periodo compariranno qui.' : 'Nessuna giornata conclusa nel periodo selezionato.' }}</p></div>
      }
    </ion-card-content></ion-card>
  </main></ion-content>
  <ion-modal #recoveryDialog class="personal-sheet register-stamp-dialog" aria-labelledby="register-stamp-title" [isOpen]="addingStamp()" [initialBreakpoint]="1" [breakpoints]="[0, 1]" [handle]="true" (didDismiss)="addingStamp.set(false)">
    <ng-template>
      <ion-content [forceOverscroll]="false">
        <section class="personal-panel">
          <header class="personal-heading">
            <h2 id="register-stamp-title">Recupera timbratura</h2>
            <ion-button fill="clear" shape="round" aria-label="Chiudi" (click)="recoveryDialog.dismiss()"><ion-icon slot="icon-only" name="close-outline" /></ion-button>
          </header>
          <div class="register-stamp-date">
            <label for="register-stamp-date">Giorno da recuperare</label>
            <input id="register-stamp-date" type="date" [max]="lastPastDate()" [value]="stampDate()" (input)="stampDate.set($any($event.target).value)" />
          </div>
          @if (stampDay()?.stamps?.at(-1)?.kind === 'finish') {
            <p role="status">La giornata è già conclusa.</p>
          }
          @if (stampDate() && stampDate() <= lastPastDate() && needsTarget()) {
            <div class="register-stamp-date">
              <label for="recovery-target">Durata prevista (minuti)</label>
              <input id="recovery-target" type="number" min="0" max="1440" step="any" inputmode="decimal" [value]="recoveryTarget() ?? defaultTarget()" (input)="recoveryTarget.set($any($event.target).value)" />
            </div>
            <div class="register-day-actions" aria-label="Durate dei turni">
              @for (target of scheduleTargets(); track target) {
                <ion-button size="small" fill="outline" (click)="recoveryTarget.set('' + target)">{{ duration(target) }}</ion-button>
              }
            </div>
          }
          <ion-button expand="block" [disabled]="!canAddStamp() || store.saving()" (click)="openPastStamp(recoveryDialog, stampSheet)">Scegli orario</ion-button>
        </section>
      </ion-content>
    </ng-template>
  </ion-modal>
  <ion-modal #dayDialog class="personal-sheet register-day-dialog" aria-labelledby="register-day-title" [isOpen]="!!dayAction()" [initialBreakpoint]="1" [breakpoints]="[0, 1]" [handle]="true" (didDismiss)="dayAction.set(null)">
    <ng-template>
      @if (dayAction(); as action) {
        <ion-content [forceOverscroll]="false">
          <section class="personal-panel">
            <header class="personal-heading">
              <h2 id="register-day-title">{{ action.kind === 'edit' ? 'Modifica giornata' : 'Elimina giornata' }}</h2>
              <ion-button fill="clear" shape="round" aria-label="Chiudi" (click)="dayDialog.dismiss()"><ion-icon slot="icon-only" name="close-outline" /></ion-button>
            </header>
            <p>{{ action.day.date | date:'EEEE d MMMM yyyy':'':'it' }}</p>
            @if (action.kind === 'edit') {
              <div class="register-stamp-date">
                <label for="day-edit-target">Durata prevista (minuti)</label>
                <input id="day-edit-target" type="number" min="0" max="1440" step="any" inputmode="decimal" [value]="editTarget()" (input)="editTarget.set($any($event.target).value)" />
              </div>
              @for (stamp of action.day.stamps; track $index) {
                <div class="register-stamp-date">
                  <label [for]="'day-edit-time-' + $index">{{ stampLabel(stamp.kind) }}</label>
                  <input [id]="'day-edit-time-' + $index" type="time" [value]="editTimes()[$index]" (input)="updateEditTime($index, $any($event.target).value)" />
                </div>
              }
            } @else {
              <p>Verranno eliminate tutte le timbrature della giornata.</p>
            }
            @if (store.error()) { <p role="alert">{{ store.error() }}</p> }
            <ion-button expand="block" shape="round" [color]="action.kind === 'delete' ? 'danger' : 'primary'"
              [disabled]="store.saving() || (action.kind === 'edit' && !canSaveEdit())" (click)="confirmDayAction(dayDialog)">
              {{ action.kind === 'edit' ? 'Salva modifiche' : 'Elimina giornata' }}
            </ion-button>
          </section>
        </ion-content>
      }
    </ng-template>
  </ion-modal>
  <app-stamp-sheet #stampSheet (saved)="showSavedDay($event)" />`,
})
export class Registro {
  protected readonly store = inject(WorkdayService);
  protected readonly now = signal(new Date());
  private readonly settings = inject(WorkSettingsService);
  protected readonly addingStamp = signal(false);
  protected readonly stampDate = signal('');
  protected readonly recoveryTarget = signal<string | null>(null);
  protected readonly scheduleTargets = computed(() => {
    const { firstTarget, secondTarget } = this.settings.value();
    return [...new Set([firstTarget, secondTarget])];
  });
  protected readonly defaultTarget = computed(() => {
    const { defaultSchedule, firstTarget, secondTarget } = this.settings.value();
    return defaultSchedule === 'first' ? firstTarget : secondTarget;
  });
  protected readonly needsTarget = computed(() => !this.stampDay()?.stamps.length);
  protected readonly dayAction = signal<{ day: Workday; kind: 'edit' | 'delete' } | null>(null);
  protected readonly editTarget = signal('');
  protected readonly editTimes = signal<string[]>([]);
  protected readonly canSaveEdit = computed(() => this.validTarget(this.editTarget()) && this.editTimes().every(Boolean));
  protected readonly lastPastDate = computed(() => {
    const yesterday = new Date(this.now());
    yesterday.setDate(yesterday.getDate() - 1);
    return dayKey(yesterday);
  });
  protected readonly stampDay = computed(() => this.store.days().find(day => day.date === this.stampDate()));
  protected readonly canAddStamp = computed(() => {
    const date = this.stampDate();
    return !!date && date <= this.lastPastDate() && this.stampDay()?.stamps.at(-1)?.kind !== 'finish'
      && (!this.needsTarget() || this.validTarget(this.recoveryTarget() ?? String(this.defaultTarget())));
  });
  protected readonly view = signal<RegisterView>('day');
  protected readonly month = signal(dayKey(new Date()).slice(0, 7));
  protected readonly year = signal(String(new Date().getFullYear()));
  protected readonly expanded = signal<string | null>(null);
  protected readonly duration = registerDuration;
  protected readonly rows = computed(() => registerRows(this.store.days(), this.view(), this.selectedPeriod() ?? '', this.now().getTime()));
  protected readonly totals = computed(() => this.rows().reduce((total, row) => ({ days: total.days + row.days.length, work: total.work + row.work, vouchers: total.vouchers + row.vouchers, balance: total.balance + row.balance }), { days: 0, work: 0, vouchers: 0, balance: 0 }));
  protected readonly availableMonths = computed(() => [...new Set(this.store.days()
    .filter(day => day.stamps.length > 0).map(day => day.date.slice(0, 7)))].sort().reverse());
  protected readonly periods = computed(() => {
    if (this.view() === 'month') return [...new Set(this.availableMonths().map(month => month.slice(0, 4)))].map(value => ({ value, label: value }));
    return this.availableMonths().map(value => ({
      value,
      label: new Date(`${value}-01T12:00:00`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }),
    }));
  });
  protected readonly selectedPeriod = computed(() => {
    const selected = this.view() === 'month' ? this.year() : this.month();
    return this.periods().find(period => period.value === selected)?.value ?? this.periods()[0]?.value;
  });

  /** Registra le icone e aggiorna i valori provvisori della giornata in corso. */
  constructor() {
    addIcons({ checkmarkCircle, closeCircle, removeCircleOutline, chevronForwardOutline, timeOutline, addOutline, closeOutline });
    const timer = window.setInterval(() => this.now.set(new Date()), 1000);
    inject(DestroyRef).onDestroy(() => window.clearInterval(timer));
  }

  /** Ripropone il turno predefinito quando si apre un nuovo recupero. */
  protected openRecovery(): void {
    this.recoveryTarget.set(null);
    this.addingStamp.set(true);
  }

  /** Controlla la durata con gli stessi limiti usati dall’archivio CSV. */
  private validTarget(value: string): boolean {
    const minutes = Number(value);
    return value !== '' && Number.isFinite(minutes) && minutes >= 0 && minutes <= 1440;
  }

  /** Apre il pannello orario con la durata scelta o quella della giornata aperta. */
  protected async openPastStamp(dialog: IonModal, sheet: StampSheet): Promise<void> {
    if (!this.canAddStamp()) return;
    const date = this.stampDate();
    const day = this.stampDay();
    const dayTarget = day?.stamps.length ? day.target : Number(this.recoveryTarget() ?? this.defaultTarget());
    if (await dialog.dismiss()) sheet.open(date, dayTarget);
  }

  /** Carica una bozza degli orari o chiede conferma per la data selezionata. */
  protected openDayAction(day: Workday, kind: 'edit' | 'delete'): void {
    this.store.error.set('');
    this.editTarget.set(String(day.target));
    this.editTimes.set(day.stamps.map(stamp => this.localTime(stamp.time)));
    this.dayAction.set({ day, kind });
  }

  /** Conserva l’ora locale nel formato del campo nativo. */
  private localTime(time: number): string {
    const date = new Date(time);
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  /** Aggiorna solo l’orario modificato nella bozza. */
  protected updateEditTime(index: number, value: string): void {
    this.editTimes.update(times => times.map((previous, position) => position === index ? value : previous));
  }

  /** Chiude il pannello solo dopo il completamento della transazione. */
  protected async confirmDayAction(dialog: IonModal): Promise<void> {
    const action = this.dayAction();
    if (!action || (action.kind === 'edit' && !this.canSaveEdit())) return;
    if (action.kind === 'delete') {
      if (await this.store.deletePastDay(action.day)) await dialog.dismiss();
      return;
    }
    const times = action.day.stamps.map((stamp, index) => {
      const hour = this.editTimes()[index];
      if (hour === this.localTime(stamp.time)) return stamp.time;
      const time = new Date(`${action.day.date}T${hour}`).getTime();
      return this.localTime(time) === hour ? time : NaN;
    });
    if (await this.store.updatePastDay(action.day, Number(this.editTarget()), times)) await dialog.dismiss();
  }

  /** Mostra il giorno appena aggiornato anche se appartiene a un altro periodo. */
  protected showSavedDay(date: string): void {
    this.view.set('day');
    this.month.set(date.slice(0, 7));
    this.expanded.set(date);
    this.addingStamp.set(false);
  }

  /** Cambia vista mantenendo l’anno del periodo attualmente selezionato. */
  protected selectView(value: string | number | undefined): void {
    if (value !== 'day' && value !== 'week' && value !== 'month') return;
    const period = this.selectedPeriod();
    if (value === 'month' && period) this.year.set(period.slice(0, 4));
    else if (this.view() === 'month' && period) this.month.set(this.availableMonths().find(month => month.startsWith(period)) ?? '');
    this.view.set(value);
    this.expanded.set(null);
  }

  /** Seleziona il mese o l’anno dei riepiloghi, chiudendo i dettagli aperti. */
  protected selectPeriod(value: string | number | undefined): void {
    if (typeof value !== 'string' || !this.periods().some(period => period.value === value)) return;
    if (this.view() === 'month') this.year.set(value);
    else this.month.set(value);
    this.expanded.set(null);
  }

  /** Individua le giornate passate che richiedono un orario di chiusura esplicito. */
  protected isIncomplete(day: Workday): boolean {
    return day.date < dayKey(this.now()) && day.stamps.length > 0 && day.stamps.at(-1)?.kind !== 'finish';
  }

  /** Espande o richiude le timbrature della riga selezionata. */
  protected toggleDetails(key: string): void { this.expanded.update(current => current === key ? null : key); }

  /** Mostra il nome italiano della timbratura nei dettagli. */
  protected stampLabel(kind: StampKind): string { return { entry: 'Entrata', pause: 'Pausa', finish: 'Fine giornata' }[kind]; }
}
