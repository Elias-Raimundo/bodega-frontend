import { Component, OnInit, DoCheck, ChangeDetectorRef } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { Observable, map } from 'rxjs';
import { PreparedProductsService } from '../../prepared-products.service';
import { ProductsService } from '../../products.service';

const API_URL = 'https://bodega-backend-9c4f.onrender.com';
// TODO: mover a environment.ts, mismo comentario que en sales.ts

@Component({
  selector: 'app-tables',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './tables.html',
  styleUrl: './tables.css'
})
export class Tables implements OnInit, DoCheck {

  tables: any[] = [];
  products: any[] = [];
  preparedProducts: any[] = [];

  tableCount = 5;

  selectedTable: any = null;
  selectedOrder: any = null;

  search = '';

  discount = 0;
  customers: any[] = [];
  selectedCustomerId: number | null = null;
  partialPaymentAmount: number | null = null;
  partialPaymentMethod = 'CASH';
  partialPaymentCustomerId: number | null = null;

  // `auto: true` => el monto se completa solo con el saldo pendiente.
  // Solo un pago puede estar en modo auto a la vez.
  payments: { method: string; amount: number; auto?: boolean }[] = [
    {
      method: 'CASH',
      amount: 0,
      auto: true
    }
  ];

  // NUEVO: flags de carga para evitar doble clic en acciones críticas
  closingTable = false;
  deletingTableId: number | null = null;
  registeringPartialPayment = false;
  creatingTables = false;
  openingTableId: number | null = null;

  // NUEVO: reparto de un ítem entre varias mesas
  splittingItem: any = null;
  splitTotal = 0;
  splitShares: {
    tableId: number;
    tableName: string;
    selected: boolean;
    isOwnTable: boolean;
    amount: number;
  }[] = [];
  splittingInProgress = false;

  constructor(
    private http: HttpClient,
    private cdRef: ChangeDetectorRef,
    private toastr: ToastrService,
    private productsService: ProductsService,
    private preparedProductsService: PreparedProductsService
  ) {}

  // El saldo de la mesa cambia por muchos lados (consumos, descuento,
  // pagos parciales), así que el pago automático se recalcula en cada
  // ciclo de pantalla. Es una cuenta chica, no pesa.
  ngDoCheck() {
    this.syncAutoPayment();
  }

  private syncAutoPayment() {
    const auto = this.payments.find(p => p.auto);
    if (!auto || !this.selectedOrder) return;

    const others = this.payments
      .filter(p => p !== auto)
      .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

    const value = Math.max(Math.round((this.getRemainingBalance() - others) * 100) / 100, 0);
    if (Number(auto.amount) !== value) auto.amount = value;
  }

  // El usuario escribió un monto a mano: ese pago deja de autocompletarse.
  onPaymentAmountChange(payment: any) {
    payment.auto = false;
  }

  // Botón "Todo": este pago se completa con lo que falta.
  fillRemaining(payment: any) {
    this.payments.forEach(p => p.auto = false);
    payment.auto = true;
    this.syncAutoPayment();
  }

  // Botón "Todo" del pago parcial: completa con el saldo pendiente.
  fillPartialRemaining() {
    this.partialPaymentAmount = this.getRemainingBalance();
  }

  ngOnInit() {
    this.loadTables();
    this.loadProducts();
    this.loadPreparedProducts();
    this.loadCustomers();
  }

  getToken() {
    return localStorage.getItem('token');
  }

  getHeaders() {
    return { Authorization: `Bearer ${this.getToken()}` };
  }

  private getErrorMessage(err: HttpErrorResponse, fallback: string): string {
    if (err.status === 0) {
      return 'No se pudo conectar con el servidor. Revisá tu conexión a internet.';
    }
    if (typeof err.error === 'string' && err.error.trim()) {
      return err.error;
    }
    if (err.error?.message) {
      return Array.isArray(err.error.message)
        ? err.error.message.join(', ')
        : err.error.message;
    }
    if (err.error?.error) {
      return err.error.error;
    }
    if (err.status === 401) {
      return 'Tu sesión expiró. Iniciá sesión de nuevo.';
    }
    return fallback;
  }

  // Orden de las mesas: 'occupied' = ocupadas primero, 'number' = alfabético (A-Z).
  // Se recuerda en esta computadora.
  tablesSort: 'occupied' | 'number' = this.readTablesSort();

  private readTablesSort(): 'occupied' | 'number' {
    try {
      return localStorage.getItem('tables_sort') === 'number' ? 'number' : 'occupied';
    } catch {
      return 'occupied';
    }
  }

  setTablesSort(mode: 'occupied' | 'number') {
    this.tablesSort = mode;
    try { localStorage.setItem('tables_sort', mode); } catch {}
    this.tables = this.sortTables(this.tables);
    this.cdRef.detectChanges();
  }

  // Orden alfabético "natural": sin distinguir mayúsculas (abril = ABRIL) y
  // con los números bien ordenados (Mesa 2 antes que Mesa 10).
  private sortTables(list: any[]): any[] {
    const byName = (a: any, b: any) =>
      (a.name || '').localeCompare(b.name || '', 'es', { numeric: true, sensitivity: 'base' });

    return [...(list || [])].sort((a, b) => {
      if (this.tablesSort === 'occupied' && !!a.occupied !== !!b.occupied) {
        return a.occupied ? -1 : 1;
      }
      return byName(a, b);
    });
  }

  loadTables() {
    this.http.get<any[]>(`${API_URL}/tables`, {
      headers: this.getHeaders()
    }).subscribe({
      next: (res) => {
        this.tables = this.sortTables(res);
        this.cdRef.detectChanges();
      },
      error: (err) => {
        console.error('Error cargando mesas:', err);
        this.toastr.error(this.getErrorMessage(err, 'No se pudieron cargar las mesas'));
      }
    });
  }

  loadProducts() {
    this.productsService.getProducts().subscribe({
      next: (res) => {
        this.products = res;
        this.cdRef.detectChanges();
      },
      error: (err) => {
        console.error('Error cargando productos:', err);
        this.toastr.error(this.getErrorMessage(err, 'No se pudieron cargar los productos'));
      }
    });
  }

  loadPreparedProducts() {
    this.preparedProductsService.getPreparedProducts().subscribe({
      next: (res) => {
        this.preparedProducts = res;
        this.cdRef.detectChanges();
      },
      error: (err) => {
        console.error('Error cargando preparados:', err);
        this.toastr.error(this.getErrorMessage(err, 'No se pudieron cargar los preparados'));
      }
    });
  }

  initTables() {
    if (this.creatingTables) return;

    if (!this.tableCount || this.tableCount <= 0) {
      this.toastr.warning('Ingresá una cantidad de mesas válida');
      return;
    }

    this.creatingTables = true;

    this.http.post<any[]>(
      `${API_URL}/tables/init?count=${this.tableCount}`,
      {},
      { headers: this.getHeaders() }
    ).subscribe({
      next: () => {
        this.creatingTables = false;
        this.toastr.success('Mesas creadas correctamente');
        this.loadTables();
      },
      error: (err) => {
        console.error('Error creando mesas:', err);
        this.creatingTables = false;
        this.toastr.error(this.getErrorMessage(err, 'Error creando mesas'));
      }
    });
  }

  // Vista activa en mobile dentro del modal de mesa: 'items' (agregar consumo)
  // o 'order' (pedido/pago). En desktop se muestran ambos paneles siempre.
  mobileTableTab: 'items' | 'order' = 'items';

  setMobileTableTab(tab: 'items' | 'order') {
    this.mobileTableTab = tab;
  }

  getOrderItemsCount() {
    return (this.selectedOrder?.items || []).reduce(
      (acc: number, i: any) => acc + i.quantity,
      0
    );
  }

  openTable(table: any) {
    // Evita que un doble clic mande dos pedidos a la vez y el backend
    // cree dos pedidos abiertos para la misma mesa.
    if (this.openingTableId !== null) return;
    this.openingTableId = table.id;

    this.selectedTable = table;
    this.mobileTableTab = 'items';

    // Si quedaban cambios guardándose de antes, se espera a que terminen
    // para traer el pedido ya actualizado.
    this.whenIdle(() => this.fetchOpenedTable(table));
  }

  private fetchOpenedTable(table: any) {
    this.http.get<any>(
      `${API_URL}/tables/${table.id}/order`,
      { headers: this.getHeaders() }
    ).subscribe({
      next: (res) => {
        this.openingTableId = null;
        this.setOrderFromServer(res);
        this.loadTables();
        this.cdRef.detectChanges();
      },
      error: (err) => {
        this.openingTableId = null;
        console.error('Error abriendo mesa:', err);
        this.toastr.error(this.getErrorMessage(err, 'No se pudo abrir la mesa'));
        // Si falló la apertura, no dejamos el modal "colgado" con una mesa
        // seleccionada pero sin pedido cargado.
        this.selectedTable = null;
      }
    });
  }

  refreshCurrentOrder() {
    if (!this.selectedTable) return;

    this.http.get<any>(
      `${API_URL}/tables/${this.selectedTable.id}/order`,
      { headers: this.getHeaders() }
    ).subscribe({
      next: (res) => {
        this.setOrderFromServer(res);
        this.loadTables();
        this.cdRef.detectChanges();
      },
      error: (err) => {
        console.error('Error refrescando pedido:', err);
        this.toastr.error(this.getErrorMessage(err, 'No se pudo actualizar el pedido'));
      }
    });
  }

  // ─── Carga rápida de consumos ─────────────────────────────────────────
  // Los cambios se muestran al instante en pantalla y se guardan en el
  // servidor por detrás, de a uno y en orden (así no se pisan aunque se
  // toque "+" muchas veces seguidas). Cuando termina la última operación
  // se toma lo que devolvió el servidor como estado final.
  private opQueue: Promise<void> = Promise.resolve();
  pendingOps = 0;
  private lastServerOrder: any = null;
  private opFailed = false;
  private loadTablesTimer: any = null;

  // La copia en pantalla es independiente de la del servidor, así los
  // cambios instantáneos no alteran el último estado confirmado.
  private setOrderFromServer(res: any) {
    this.lastServerOrder = res;
    this.selectedOrder = res ? structuredClone(res) : res;
  }

  private itemKey(i: any) {
    return i.itemType === 'PREPARED'
      ? `PREPARED-${i.preparedProductId}`
      : `PRODUCT-${i.productId}`;
  }

  // Ítem "normal" (no compartido) de ese producto en el pedido dado
  private findPlainItem(order: any, key: string) {
    return (order?.items || []).find(
      (i: any) => !i.linkedGroupId && this.itemKey(i) === key
    );
  }

  private enqueueOp(tableId: number, run: () => Observable<any> | null) {
    this.pendingOps++;

    this.opQueue = this.opQueue.then(() => new Promise<void>(resolve => {
      const finish = () => {
        this.pendingOps--;
        if (this.pendingOps === 0) this.onQueueIdle(tableId);
        resolve();
      };

      let req: Observable<any> | null = null;
      try {
        req = run();
      } catch (e) {
        console.error(e);
        this.opFailed = true;
      }
      if (!req) { finish(); return; }

      req.subscribe({
        next: (res) => {
          if (res && Array.isArray(res.items)) {
            this.lastServerOrder = res;
          }
          finish();
        },
        error: (err) => {
          console.error('Error guardando cambio en la mesa:', err);
          this.opFailed = true;
          this.toastr.error(this.getErrorMessage(err, 'No se pudo guardar un cambio de la mesa'));
          finish();
        }
      });
    }));
  }

  private onQueueIdle(tableId: number) {
    const sameTable = this.selectedTable?.id === tableId;

    if (this.opFailed) {
      this.opFailed = false;
      if (sameTable) this.refreshCurrentOrder();
    } else if (sameTable && this.lastServerOrder) {
      this.selectedOrder = structuredClone(this.lastServerOrder);
      this.cdRef.detectChanges();
    }

    this.scheduleLoadTables();
  }

  // Corre la acción cuando ya se guardaron todos los cambios pendientes
  private whenIdle(fn: () => void) {
    this.opQueue = this.opQueue.then(() => {
      try { fn(); } catch (e) { console.error(e); }
    });
  }

  private scheduleLoadTables() {
    clearTimeout(this.loadTablesTimer);
    this.loadTablesTimer = setTimeout(() => this.loadTables(), 400);
  }

  private markTableOccupied() {
    const occupied = (this.selectedOrder?.items || []).length > 0;
    const t = this.tables.find(x => x.id === this.selectedTable?.id);
    if (t) t.occupied = occupied;
    if (this.selectedTable) this.selectedTable.occupied = occupied;
  }

  addProductToTable(product: any) {
    this.addItemToTable({
      itemType: 'PRODUCT',
      productId: product.id,
      preparedProductId: null,
      quantity: 1
    }, product);
  }

  addPreparedToTable(prepared: any) {
    this.addItemToTable({
      itemType: 'PREPARED',
      productId: null,
      preparedProductId: prepared.id,
      quantity: 1
    }, prepared);
  }

  addItemToTable(item: any, source?: any) {
    if (!this.selectedTable || !this.selectedOrder) return;

    const tableId = this.selectedTable.id;
    const key = this.itemKey(item);

    // 1) Al instante en pantalla
    const existing = this.findPlainItem(this.selectedOrder, key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      this.selectedOrder.items = [
        ...(this.selectedOrder.items || []),
        {
          id: null,
          itemType: item.itemType,
          productId: item.productId,
          preparedProductId: item.preparedProductId,
          productName: source?.name || '',
          price: Number(source?.price) || 0,
          quantity: item.quantity,
          linkedGroupId: null
        }
      ];
    }
    this.markTableOccupied();
    this.cdRef.detectChanges();

    // 2) Se guarda por detrás (el servidor suma al ítem existente)
    this.enqueueOp(tableId, () =>
      this.http.post<any>(
        `${API_URL}/tables/${tableId}/items`,
        item,
        { headers: this.getHeaders() }
      )
    );
  }

  increaseItem(item: any) {
    // No se bloquea por falta de stock: el backend permite vender
    // aunque el stock quede en cero o negativo.
    if (item.linkedGroupId) return;

    this.addItemToTable({
      itemType: item.itemType,
      productId: item.itemType === 'PRODUCT' ? item.productId : null,
      preparedProductId: item.itemType === 'PREPARED' ? item.preparedProductId : null,
      quantity: 1
    }, { name: item.productName, price: item.price });
  }

  decreaseItem(item: any) {
    if (!this.selectedTable || item.linkedGroupId) return;

    const tableId = this.selectedTable.id;
    const key = this.itemKey(item);

    item.quantity--;
    if (item.quantity <= 0) {
      this.selectedOrder.items = this.selectedOrder.items.filter((i: any) => i !== item);
    }
    this.markTableOccupied();
    this.cdRef.detectChanges();

    this.enqueueOp(tableId, () => {
      // Se busca el ítem real en el último estado del servidor
      // (puede ser uno recién creado que todavía no tenía id).
      const server = this.findPlainItem(this.lastServerOrder, key)
        || (item.id ? item : null);
      if (!server?.id) return null;

      return this.http.put<any>(
        `${API_URL}/tables/items/${server.id}/quantity?quantity=${server.quantity - 1}`,
        {},
        { headers: this.getHeaders() }
      );
    });
  }

  updateItemQuantity(item: any, quantity: number) {
    if (!this.selectedTable) return;
    const tableId = this.selectedTable.id;

    this.enqueueOp(tableId, () =>
      this.http.put<any>(
        `${API_URL}/tables/items/${item.id}/quantity?quantity=${quantity}`,
        {},
        { headers: this.getHeaders() }
      )
    );
  }

  removeItem(item: any) {
    if (!this.selectedTable) return;

    const tableId = this.selectedTable.id;
    const key = this.itemKey(item);
    const linked = !!item.linkedGroupId;

    this.selectedOrder.items = this.selectedOrder.items.filter((i: any) => i !== item);
    this.markTableOccupied();
    this.cdRef.detectChanges();

    this.enqueueOp(tableId, () => {
      const id = linked
        ? item.id
        : (this.findPlainItem(this.lastServerOrder, key)?.id ?? item.id);
      if (!id) return null;

      return this.http.delete(
        `${API_URL}/tables/items/${id}`,
        { headers: this.getHeaders() }
      ).pipe(
        // El DELETE no devuelve el pedido: se actualiza la copia local
        map(() => {
          if (this.lastServerOrder) {
            this.lastServerOrder = {
              ...this.lastServerOrder,
              items: (this.lastServerOrder.items || []).filter((i: any) => i.id !== id)
            };
          }
          return null;
        })
      );
    });
  }

  // Nombre limpio: los ítems divididos con la versión anterior
  // tenían " (compartido)" pegado al nombre; ahora eso lo muestra la etiqueta.
  getItemDisplayName(item: any): string {
    return (item.productName || '').replace(/\s*\(compartido\)\s*$/, '');
  }

  // NUEVO: dividir un ítem (ej. unas papas) entre varias mesas, con
  // montos iguales o desiguales.
  openSplitModal(item: any) {
    // Un ítem recién agregado todavía no tiene id: se espera a que se guarde
    if (this.pendingOps > 0 || !item.id) {
      const key = this.itemKey(item);
      this.whenIdle(() => {
        const saved = this.findPlainItem(this.selectedOrder, key);
        if (saved?.id) this.openSplitModal(saved);
      });
      return;
    }
    if (!this.selectedTable) return;

    this.splittingItem = item;
    this.splitTotal = Math.round(item.price * item.quantity * 100) / 100;

    this.splitShares = [
      {
        tableId: this.selectedTable.id,
        tableName: `${this.selectedTable.name} (esta mesa)`,
        selected: true,
        isOwnTable: true,
        amount: this.splitTotal
      },
      ...this.tables
        .filter(t => t.id !== this.selectedTable.id)
        .map(t => ({
          tableId: t.id,
          tableName: t.name,
          selected: false,
          isOwnTable: false,
          amount: 0
        }))
    ];

    this.cdRef.detectChanges();
  }

  toggleSplitShare(share: any) {
    if (share.isOwnTable) return; // la mesa actual siempre participa
    share.selected = !share.selected;
    if (!share.selected) {
      share.amount = 0;
    }
  }

  getSplitSelectedShares() {
    return this.splitShares.filter(s => s.selected);
  }

  getSplitSum() {
    return this.getSplitSelectedShares().reduce(
      (acc, s) => acc + (Number(s.amount) || 0),
      0
    );
  }

  splitSumMatches() {
    return Math.abs(this.getSplitSum() - this.splitTotal) <= 0.01;
  }

  // Reparte en partes iguales entre las mesas tildadas, ajustando
  // centavos de redondeo en la última para que cierre exacto.
  // Reparte en partes iguales SIN centavos: cada mesa paga pesos enteros
  // y la diferencia (1 peso) va a las primeras mesas.
  // Ej: $5000 entre 3 → $1667, $1667, $1666.
  splitEqually() {
    const selected = this.getSplitSelectedShares();
    if (!selected.length) return;

    const n = selected.length;
    const base = Math.floor(this.splitTotal / n);
    selected.forEach(s => s.amount = base);

    let remainder = Math.round((this.splitTotal - base * n) * 100) / 100;

    // Pesos sobrantes: uno a cada mesa, empezando por la primera
    for (let i = 0; remainder >= 1 && i < n; i++) {
      selected[i].amount += 1;
      remainder = Math.round((remainder - 1) * 100) / 100;
    }

    // Solo si el producto mismo tenía centavos, quedan en la primera
    if (remainder > 0) {
      selected[0].amount = Math.round((selected[0].amount + remainder) * 100) / 100;
    }

    this.cdRef.detectChanges();
  }

  confirmSplit() {
    if (!this.splittingItem) return;

    // Primero se terminan de guardar los consumos recién cargados
    if (this.pendingOps > 0) {
      this.whenIdle(() => this.confirmSplit());
      return;
    }

    const selected = this.getSplitSelectedShares();

    if (selected.length < 2) {
      this.toastr.warning('Elegí al menos otra mesa para repartir el ítem');
      return;
    }

    if (selected.some(s => !s.amount || Number(s.amount) <= 0)) {
      this.toastr.warning('Cada parte del reparto debe ser mayor a cero');
      return;
    }

    if (!this.splitSumMatches()) {
      this.toastr.warning('La suma de las partes no coincide con el total del ítem');
      return;
    }

    if (this.splittingInProgress) return;
    this.splittingInProgress = true;

    const shares = selected.map(s => ({
      tableId: s.tableId,
      amount: Number(s.amount)
    }));

    this.http.post<any[]>(
      `${API_URL}/tables/items/${this.splittingItem.id}/split`,
      { shares },
      { headers: this.getHeaders() }
    ).subscribe({
      next: () => {
        this.splittingInProgress = false;
        this.toastr.success('Ítem repartido entre las mesas');
        this.closeSplitModal();
        this.refreshCurrentOrder();
        this.loadTables();
      },
      error: (err) => {
        console.error('Error repartiendo ítem:', err);
        this.splittingInProgress = false;
        this.toastr.error(this.getErrorMessage(err, 'No se pudo repartir el ítem'));
      }
    });
  }

  closeSplitModal() {
    this.splittingItem = null;
    this.splitShares = [];
    this.splitTotal = 0;
  }

  getAlreadyPaid() {
    if (!this.selectedOrder?.partialPayments) return 0;
    return this.selectedOrder.partialPayments.reduce(
      (acc: number, p: any) => acc + Number(p.amount),
      0
    );
  }

  getRemainingBalance() {
    return Math.max(
      this.getTotalWithDiscount() - this.getAlreadyPaid(),
      0
    );
  }

  registerPartialPayment() {
    if (!this.selectedTable) return;

    // Primero se terminan de guardar los consumos recién cargados
    if (this.pendingOps > 0) {
      this.whenIdle(() => this.registerPartialPayment());
      return;
    }

    if (!this.partialPaymentAmount || this.partialPaymentAmount <= 0) {
      this.toastr.warning('Ingrese un monto válido');
      return;
    }

    if (this.partialPaymentAmount > this.getRemainingBalance() + 0.01) {
      this.toastr.warning('El monto supera el saldo pendiente');
      return;
    }

    if (this.partialPaymentMethod === 'CURRENT_ACCOUNT' && !this.partialPaymentCustomerId) {
      this.toastr.warning('Seleccioná un cliente para cuenta corriente');
      return;
    }

    if (this.registeringPartialPayment) return;
    this.registeringPartialPayment = true;

    this.http.post<any>(
      `${API_URL}/tables/${this.selectedTable.id}/partial-payment`,
      {
        amount: this.partialPaymentAmount,
        method: this.partialPaymentMethod,
        customerId: this.partialPaymentMethod === 'CURRENT_ACCOUNT'
          ? this.partialPaymentCustomerId
          : null
      },
      { headers: this.getHeaders() }
    ).subscribe({
      next: (res) => {
        this.registeringPartialPayment = false;
        this.setOrderFromServer(res);
        this.partialPaymentAmount = null;
        this.partialPaymentMethod = 'CASH';
        this.partialPaymentCustomerId = null;
        this.toastr.success('Pago registrado');
        this.cdRef.detectChanges();
      },
      error: (err) => {
        console.error('Error registrando pago parcial:', err);
        this.registeringPartialPayment = false;
        this.toastr.error(this.getErrorMessage(err, 'Error registrando el pago parcial'));
      }
    });
  }

  deleteTable(tableId: number, event: Event) {
    event.stopPropagation();

    if (!confirm('¿Eliminar esta mesa?')) return;

    if (this.deletingTableId === tableId) return;
    this.deletingTableId = tableId;

    this.http.delete(
      `${API_URL}/tables/${tableId}`,
      { headers: this.getHeaders() }
    ).subscribe({
      next: () => {
        this.deletingTableId = null;
        this.toastr.success('Mesa eliminada');
        this.loadTables();
        this.cdRef.detectChanges();
      },
      error: (err) => {
        console.error('Error eliminando mesa:', err);
        this.deletingTableId = null;
        this.toastr.error(this.getErrorMessage(err, 'No se pudo eliminar la mesa'));
      }
    });
  }

  updateTableName() {
    if (!this.selectedTable) return;

    this.http.put<any>(
      `${API_URL}/tables/${this.selectedTable.id}`,
      { name: this.selectedTable.name },
      { headers: this.getHeaders() }
    ).subscribe({
      next: (res) => {
        this.selectedTable = res;
        this.loadTables();
        this.cdRef.detectChanges();
      },
      error: (err) => {
        console.error('Error actualizando nombre:', err);
        this.toastr.error(this.getErrorMessage(err, 'No se pudo actualizar el nombre'));
      }
    });
  }

  addPayment() {
    // El pago nuevo toma lo que falta; los anteriores quedan fijos.
    this.payments.forEach(p => p.auto = false);
    this.payments.push({
      method: 'TRANSFER',
      amount: 0,
      auto: true
    });

    this.cdRef.detectChanges();
  }

  removePayment(index: number) {
    if (this.payments.length === 1) return;

    this.payments.splice(index, 1);

    if (this.payments.length === 1) {
      this.payments[0].auto = true;
    }

    this.cdRef.detectChanges();
  }

  getPaymentsTotal() {
    return this.payments.reduce(
      (acc, p) => acc + Number(p.amount),
      0
    );
  }

  paymentsMatch() {
    return Math.abs(
      this.getPaymentsTotal() - this.getRemainingBalance()
    ) <= 0.01;
  }

  closeTable() {
    if (!this.selectedTable) return;

    // Primero se terminan de guardar los consumos recién cargados
    if (this.pendingOps > 0) {
      this.whenIdle(() => this.closeTable());
      return;
    }

    if (!this.selectedOrder?.items?.length) {
      this.toastr.warning('La mesa no tiene productos cargados');
      return;
    }

    if (this.hasCurrentAccount() && !this.selectedCustomerId) {
      this.toastr.warning('Seleccioná un cliente para cuenta corriente');
      return;
    }

    if (!this.paymentsMatch()) {
      const diferencia = (
        this.getRemainingBalance() - this.getPaymentsTotal()
      ).toFixed(2);
      this.toastr.warning(
        `Los pagos no coinciden con el saldo pendiente (diferencia: $${diferencia})`
      );
      return;
    }

    if (this.closingTable) return;
    this.closingTable = true;

    this.http.post(
      `${API_URL}/tables/${this.selectedTable.id}/close`,
      {
        payments: this.payments.map(p => ({
          method: p.method,
          amount: Number(p.amount)
        })),
        discount: Number(this.discount) || 0,
        customerId: this.selectedCustomerId || null
      },
      { headers: this.getHeaders() }
    ).subscribe({
      next: () => {
        this.closingTable = false;
        this.toastr.success('Mesa cerrada correctamente');

        this.selectedTable = null;
        this.selectedOrder = null;
        this.search = '';
        this.discount = 0;
        this.selectedCustomerId = null;
        this.partialPaymentAmount = null;
        this.partialPaymentMethod = 'CASH';
        this.partialPaymentCustomerId = null;
        this.payments = [
          {
            method: 'CASH',
            amount: 0,
            auto: true
          }
        ];
        this.productsService.invalidateCache();
        this.loadTables();
        this.loadProducts();
        this.loadPreparedProducts();

        this.cdRef.detectChanges();
      },
      error: (err) => {
        console.error('Error cerrando mesa:', err);
        this.closingTable = false;
        this.toastr.error(this.getErrorMessage(err, 'Error cerrando la mesa'));
        this.cdRef.detectChanges();
      }
    });
  }

  loadCustomers() {
    this.http.get<any[]>(`${API_URL}/customers`, {
      headers: this.getHeaders()
    }).subscribe({
      next: (res) => {
        this.customers = res;
        this.cdRef.detectChanges();
      },
      error: (err) => {
        console.error('Error cargando clientes:', err);
        this.toastr.error(this.getErrorMessage(err, 'No se pudieron cargar los clientes'));
      }
    });
  }

  hasCurrentAccount() {
    return this.payments.some(p => p.method === 'CURRENT_ACCOUNT');
  }

  closeModal() {
    this.selectedTable = null;
    this.selectedOrder = null;
    this.search = '';
    this.discount = 0;
    this.selectedCustomerId = null;
    this.partialPaymentAmount = null;
    this.partialPaymentMethod = 'CASH';
    this.partialPaymentCustomerId = null;

    this.payments = [
      {
        method: 'CASH',
        amount: 0,
        auto: true
      }
    ];

    this.loadTables();

    this.cdRef.detectChanges();
  }

  get filteredProducts() {
    return this.products.filter(p =>
      p.name.toLowerCase()
        .includes(this.search.toLowerCase())
    );
  }

  get filteredPreparedProducts() {
    return this.preparedProducts.filter(p =>
      p.name.toLowerCase()
        .includes(this.search.toLowerCase())
    );
  }

  getOrderTotal() {
    if (!this.selectedOrder?.items) {
      return 0;
    }

    return this.selectedOrder.items.reduce(
      (acc: number, item: any) =>
        acc + item.price * item.quantity,
      0
    );
  }

  getTotalWithDiscount() {
    const discount = Number(this.discount) || 0;
    return Math.max(
      this.getOrderTotal() - discount,
      0
    );
  }

}