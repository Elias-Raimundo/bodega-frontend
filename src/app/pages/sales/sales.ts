import { Component, OnInit } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { ProductsService } from '../../products.service';

const API_URL = 'https://bodega-backend-9c4f.onrender.com';

interface SalePaymentForm {
  method: string;
  amount: number;
  auto?: boolean;
}


@Component({
  selector: 'app-sales',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './sales.html',
  styleUrl: './sales.css'
})
export class Sales implements OnInit {

  products: any[] = [];
  customers: any[] = [];
  checkoutAttempted = false;

  cart: any[] = [];
  search = '';
  discount = 0;
  categories: any[] = [];
  selectedCategoryId: number | null = null;
  filteredProducts: any[] = [];
  groupedProductsMap: any = {};
  selectedCustomerId: number | null = null;
  newCustomerName = '';

  loadingProducts = false;

  checkoutLoading = false;
  creatingCustomer = false;

  searchTimeout: any = null;

  // Vista activa en mobile: 'products' (catálogo) o 'cart' (pedido/pago).
  // En desktop ambos paneles se muestran siempre (ver sales.css).
  mobileTab: 'products' | 'cart' = 'products';

  setMobileTab(tab: 'products' | 'cart') {
    this.mobileTab = tab;
  }

  getCartItemsCount() {
    return this.cart.reduce((acc, p) => acc + p.quantity, 0);
  }

  // `auto: true` => el monto se completa solo con lo que falta para llegar al total.
  // Solo un pago puede estar en modo auto a la vez.
  payments: SalePaymentForm[] = [
    {
      method: 'CASH',
      amount: 0,
      auto: true
    }
  ];

  constructor(
    private http: HttpClient,
    private cd: ChangeDetectorRef,
    private toastr: ToastrService,
    private productsService: ProductsService
  ) {}

  ngOnInit() {
    this.loadCart();
    this.loadProducts();
    this.loadCustomers();
    this.loadCategories();
  }

  getToken() {
    return localStorage.getItem('token');
  }

  getHeaders() {
    return {
      Authorization: `Bearer ${this.getToken()}`
    };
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

  loadProducts(search: string = '', categoryId: number | null = null) {
    this.loadingProducts = true;
    this.cd.detectChanges();

    this.productsService.getProducts(search, categoryId).subscribe({
      next: (res) => {
        this.products = res;

        const groups: any = {};
        res.forEach(p => {
          const category = p.category?.name || 'Sin categoria';
          if (!groups[category]) groups[category] = [];
          groups[category].push(p);
        });
        this.groupedProductsMap = groups;
        this.filteredProducts = res;
        this.loadingProducts = false;
        this.cd.detectChanges();
      },
      error: (err) => {
        console.error('Error fetching products:', err);
        this.toastr.error(
          this.getErrorMessage(err, 'No se pudieron cargar los productos')
        );
        this.loadingProducts = false;
        this.cd.detectChanges();
      }
    });
  }

  loadCategories() {
    this.http.get<any[]>(
      `${API_URL}/categories`,
      { headers: this.getHeaders() }
    ).subscribe({
      next: (res) => {
        this.categories = res.sort((a: any, b: any) =>
          a.name.localeCompare(b.name)
        );
        this.cd.detectChanges();
      },
      error: (err) => {
        console.error('Error cargando categorías:', err);
        this.toastr.error(
          this.getErrorMessage(err, 'No se pudieron cargar las categorías')
        );
      }
    });
  }

  loadCustomers() {
    this.http.get<any[]>(
      `${API_URL}/customers`,
      { headers: this.getHeaders() }
    ).subscribe({
      next: (res) => {
        this.customers = res;
        this.cd.detectChanges();
      },
      error: (err) => {
        console.error('Error cargando clientes:', err);
        this.toastr.error(
          this.getErrorMessage(err, 'No se pudieron cargar los clientes')
        );
      }
    });
  }

  updateFilteredProducts() {

    if (this.selectedCategoryId !== null) {
      this.loadProducts(this.search, this.selectedCategoryId);
      return;
    }

    this.filteredProducts = this.products;
    const groups: any = {};
    this.filteredProducts.forEach(p => {
      const category = p.category?.name || 'Sin categoria';
      if (!groups[category]) groups[category] = [];
      groups[category].push(p);
    });
    this.groupedProductsMap = groups;
    this.cd.detectChanges();
  }

  addProductToCart(product: any) {
    const existing = this.cart.find(
      p => p.itemType === 'PRODUCT' && p.productId === product.id
    );

    // Se permite vender sin stock (el stock puede quedar en negativo,
    // igual que en las mesas).
    if (existing) {
      existing.quantity++;
    } else {
      this.cart.push({
        itemType: 'PRODUCT',
        productId: product.id,
        name: product.name,
        quantity: 1,
        price: product.price,
        stock: product.stock
      });
    }

    this.saveCart();
  }

  onSearchChange() {
    clearTimeout(this.searchTimeout);
    this.searchTimeout = setTimeout(() => {
      this.loadProducts(this.search);
    }, 300);
  }

  checkout() {
    this.checkoutAttempted = true;

    if (this.cart.length === 0) {
      this.toastr.warning('Agregá al menos un producto');
      return;
    }

    if (this.payments.some(p => Number(p.amount) <= 0)) {
      this.toastr.warning('Todos los pagos deben tener un monto mayor a cero');
      return;
    }

    if (this.hasCurrentAccountPayment() && !this.selectedCustomerId) {
      this.toastr.warning('Debe seleccionar un cliente para cuenta corriente');
      return;
    }

    if (Math.abs(this.getPaymentsTotal() - this.getTotal()) > 0.01) {
      this.toastr.warning('El total pagado no coincide');
      return;
    }

    if (this.checkoutLoading) {
      return;
    }

    const items = this.cart.map(p => ({
      itemType: p.itemType,
      productId: p.itemType === 'PRODUCT' ? p.productId : null,
      preparedProductId:
        p.itemType === 'PREPARED'
          ? p.preparedProductId
          : null,
      quantity: p.quantity
    }));

    this.checkoutLoading = true;
    this.cd.detectChanges();

    this.http.post<any>(
      `${API_URL}/sales`,
      {
        items,
        payments: this.payments.map(p => ({
          method: p.method,
          amount: Number(p.amount)
        })),
        discount: Number(this.discount) || 0,
        customerId: this.hasCurrentAccountPayment()
          ? this.selectedCustomerId
          : null
      },
      {
        headers: this.getHeaders()
      }
    ).subscribe({
      next: (res) => {
        this.checkoutLoading = false;

        if (!res || !res.id) {
          this.toastr.error('La venta no se guardó correctamente');
          this.cd.detectChanges();
          return;
        }

        this.handleSuccess();
        this.cd.detectChanges();
      },
      error: (err) => {
        console.error('Error backend:', err);
        this.checkoutLoading = false;
        this.toastr.error(
          this.getErrorMessage(err, 'Error al realizar la venta')
        );
        this.cd.detectChanges();
      }
    });
  }

  handleSuccess() {
    this.checkoutAttempted = false;
    this.toastr.success('Venta realizada');

    this.cart = [];
    this.discount = 0;
    this.selectedCustomerId = null;
    this.newCustomerName = '';

    this.payments = [
      {
        method: 'CASH',
        amount: 0,
        auto: true
      }
    ];

    this.clearCartStorage();
    this.productsService.invalidateCache();
    this.loadProducts();
    this.loadCustomers();
  }

  increase(item: any) {
    item.quantity++;
    this.saveCart();
  }

  decrease(item: any) {
    item.quantity--;

    if (item.quantity <= 0) {
      this.remove(item);
      return;
    }

    this.saveCart();
  }

  trackById(index: number, item: any) {
    return `${item.itemType}-${item.productId || item.preparedProductId}`;
  }

  remove(item: any) {
    this.cart = this.cart.filter(p =>
      !(
        p.itemType === item.itemType &&
        p.productId === item.productId &&
        p.preparedProductId === item.preparedProductId
      )
    );

    this.saveCart();
  }

  addPayment() {
    // El pago nuevo toma lo que falta; los anteriores quedan con su monto fijo.
    this.payments.forEach(p => p.auto = false);
    this.payments.push({
      method: 'TRANSFER',
      amount: 0,
      auto: true
    });

    this.saveCart();
  }

  // El usuario escribió un monto a mano: ese pago deja de autocompletarse.
  onPaymentAmountChange(payment: SalePaymentForm) {
    payment.auto = false;
    this.saveCart();
  }

  // Botón "Todo": este pago se completa con lo que falta (y se mantiene sincronizado).
  fillRemaining(payment: SalePaymentForm) {
    this.payments.forEach(p => p.auto = false);
    payment.auto = true;
    this.saveCart();
  }

  private syncAutoPayment() {
    const auto = this.payments.find(p => p.auto);
    if (!auto) return;

    const others = this.payments
      .filter(p => p !== auto)
      .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

    auto.amount = Math.max(this.getTotal() - others, 0);
  }

  removePayment(index: number) {
    if (this.payments.length === 1) {
      return;
    }

    this.payments.splice(index, 1);

    // Si queda un solo pago, vuelve a seguir el total automáticamente.
    if (this.payments.length === 1) {
      this.payments[0].auto = true;
    }

    if (!this.hasCurrentAccountPayment()) {
      this.selectedCustomerId = null;
    }

    this.saveCart();
  }

  getPaymentsTotal() {
    return this.payments.reduce(
      (acc, p) => acc + Number(p.amount),
      0
    );
  }

  paymentMethods() {
    return Math.abs(this.getPaymentsTotal() - this.getTotal()) <= 0.01;
  }

  hasCurrentAccountPayment() {
    return this.payments.some(
      p => p.method === 'CURRENT_ACCOUNT'
    );
  }

  createQuickCustomer() {
    if (!this.newCustomerName.trim()) {
      this.toastr.warning('Ingrese el nombre del cliente');
      return;
    }

    if (this.creatingCustomer) {
      return;
    }

    this.creatingCustomer = true;

    this.http.post<any>(
      `${API_URL}/customers`,
      {
        name: this.newCustomerName
      },
      {
        headers: this.getHeaders()
      }
    ).subscribe({
      next: (res) => {
        this.creatingCustomer = false;
        this.customers.push(res);
        this.selectedCustomerId = res.id;
        this.newCustomerName = '';
        this.saveCart();
        this.toastr.success('Cliente creado');
        this.cd.detectChanges();
      },
      error: (err) => {
        console.error('Error creando cliente:', err);
        this.creatingCustomer = false;
        this.toastr.error(
          this.getErrorMessage(err, 'Error creando cliente')
        );
        this.cd.detectChanges();
      }
    });
  }

  getSubtotal() {
    return this.cart.reduce(
      (acc, p) => acc + p.quantity * p.price,
      0
    );
  }

  getTotal() {
    const subtotal = this.getSubtotal();
    const discount = Number(this.discount) || 0;

    return Math.max(subtotal - discount, 0);
  }

  saveCart() {
    this.syncAutoPayment();

    localStorage.setItem(
      'sales_cart',
      JSON.stringify({
        cart: this.cart,
        payments: this.payments,
        discount: this.discount,
        selectedCustomerId: this.selectedCustomerId
      })
    );
  }

  loadCart() {
    const saved = localStorage.getItem('sales_cart');

    if (!saved) return;

    try {
      const data = JSON.parse(saved);

      this.cart = data.cart || [];

      this.payments = data.payments || [
        {
          method: 'CASH',
          amount: 0,
          auto: true
        }
      ];

      this.discount = data.discount || 0;
      this.selectedCustomerId = data.selectedCustomerId || null;

      // Carritos guardados antes de este cambio no tienen `auto`.
      if (
        this.payments.length === 1 &&
        this.payments[0].auto === undefined &&
        (!Number(this.payments[0].amount) ||
          Math.abs(Number(this.payments[0].amount) - this.getTotal()) <= 0.01)
      ) {
        this.payments[0].auto = true;
      }
      this.syncAutoPayment();
    } catch (e) {
      console.error('Error leyendo carrito guardado:', e);
      this.clearCartStorage();
    }
  }

  clearCartStorage() {
    localStorage.removeItem('sales_cart');
  }

  toNumber(val: any): number {
    return Number(val);
  }
}

