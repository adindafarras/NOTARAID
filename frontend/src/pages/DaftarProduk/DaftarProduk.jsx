// Halaman Daftar Produk (list + edit + laporan kadaluarsa). Terhubung ke: services/productService.js, EditProdukModal.jsx, BarangKadaluarsaModal.jsx, ProductActionsMenu.jsx
import { useCallback, useEffect, useState } from 'react';
import Card from '../../components/Card';
import Toast from '../../components/Toast/Toast';
import LoadingOverlay from '../../components/LoadingOverlay/LoadingOverlay';
import ConfirmModal from '../../components/Modal/ConfirmModal';
import aksiIcon from '../../assets/aksi.svg';
import ProductSearchField from '../../components/ProductSearchField/ProductSearchField';
import EditProdukModal from './EditProdukModal';
import BarangKadaluarsaModal from './BarangKadaluarsaModal';
import ProductActionsMenu from './ProductActionsMenu';
import CategorySelect from '../../components/CategorySelect/CategorySelect';
import { PRODUCT_CATEGORIES } from '../../utils/categories';
import { formatInvoicePrice } from '../../utils/invoicePrice';
import { getAllProducts, upsertProduct, deleteProduct, reportExpiredProduct } from '../../services/productService';
import { onDataChanged } from '../../services/liveSync';
import '../../styles/catalogPage.css';
import './DaftarProduk.css';

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(window.innerWidth <= breakpoint);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= breakpoint);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [breakpoint]);
  return isMobile;
}

function formatRupiah(value) {
  return `Rp. ${Math.round(Number(value || 0)).toLocaleString('id-ID')}`;
}

export default function DaftarProduk() {
  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [toast, setToast] = useState(null);
  const [activeMenuId, setActiveMenuId] = useState(null);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [editingProduct, setEditingProduct] = useState(null);
  const [expiredProduct, setExpiredProduct] = useState(null);
  const [productToDelete, setProductToDelete] = useState(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isSavingExpired, setIsSavingExpired] = useState(false);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);
  const isMobile = useIsMobile(768);

  const showToast = (type, message) => setToast({ type, message });

  const loadProducts = useCallback(async () => {
    try {
      setIsLoading(true);
      const data = await getAllProducts({ includeInvoicePrice: true });
      setProducts(data);
    } catch {
      setToast({ type: 'error', message: 'Gagal memuat daftar produk. Silakan coba lagi.' });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) loadProducts(); });
    const unsubscribe = onDataChanged(loadProducts);
    return () => { active = false; unsubscribe(); };
  }, [loadProducts]);

  const filterOptions = [
    { value: 'ALL', label: 'Semua Kategori' },
    ...PRODUCT_CATEGORIES.map((cat) => ({ value: cat, label: cat })),
    { value: 'UNCATEGORIZED', label: 'Belum Dikategori' },
  ];

  const filtered = products.filter((p) => {
    const matchesSearch = p.itemName?.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (selectedCategory === 'ALL') return true;
    const cat = p.kategori?.trim() || '';
    if (selectedCategory === 'UNCATEGORIZED') return cat === '';
    return cat === selectedCategory;
  });

  const hasActiveFilter = search.trim() !== '' || selectedCategory !== 'ALL';

  const handleSaveEdit = async (productId, payload) => {
    setIsSavingEdit(true);
    try {
      // productId dikirim eksplisit supaya update selalu kena dokumen yang sedang diedit (bukan re-derive via slugify).
      await upsertProduct({ id: productId, ...payload });
      await loadProducts();
      setEditingProduct(null);
      showToast('success', 'Produk berhasil diperbarui.');
    } catch {
      showToast('error', 'Gagal menyimpan perubahan produk. Silakan coba lagi.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Dipanggil dari EditProdukModal — tutup modal edit, buka konfirmasi hapus di tempatnya.
  const handleRequestDeleteProduct = (product) => {
    setEditingProduct(null);
    setProductToDelete(product);
  };

  const handleConfirmDeleteProduct = async () => {
    setIsDeletingProduct(true);
    try {
      await deleteProduct(productToDelete.id);
      await loadProducts();
      setProductToDelete(null);
      showToast('success', 'Produk berhasil dihapus.');
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Gagal menghapus produk. Silakan coba lagi.');
    } finally {
      setIsDeletingProduct(false);
    }
  };

  const handleConfirmExpired = async (productId, quantity, date) => {
    setIsSavingExpired(true);
    try {
      const result = await reportExpiredProduct(productId, { quantity, date });
      await loadProducts();
      setExpiredProduct(null);
      showToast('success', result.message || 'Kerugian berhasil dicatat.');
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Gagal mencatat barang kadaluarsa.');
    } finally {
      setIsSavingExpired(false);
    }
  };

  return (
    <div className="catalog-page">
      <h1 className="catalog-page-title">Daftar Produk</h1>

      <div className="dp-toolbar">
        <ProductSearchField
          label="Cari Produk"
          placeholder="Cari Produk"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="dp-filter-select">
          <CategorySelect
            value={selectedCategory}
            onChange={setSelectedCategory}
            options={filterOptions}
            variant="filter"
            ariaLabel="Filter kategori produk"
          />
        </div>
      </div>

      {hasActiveFilter && !isLoading && (
        <div className="dp-filter-summary">
          <span>
            Menampilkan <strong>{filtered.length}</strong> dari <strong>{products.length}</strong> produk
          </span>
          <button
            type="button"
            className="dp-reset-filter-btn"
            onClick={() => {
              setSearch('');
              setSelectedCategory('ALL');
            }}
          >
            Reset Filter
          </button>
        </div>
      )}

      {isLoading && <LoadingOverlay message="Memuat produk..." />}

      <Card style={{ padding: isMobile ? '16px' : '24px' }}>
        {!isLoading && !isMobile && (
          <div className="dp-table-wrapper">
            <table className="dp-table">
              <thead>
                <tr>
                  <th>Nama Produk</th>
                  <th>Kategori</th>
                  <th>Harga Beli Nota</th>
                  <th>Harga Beli Satuan</th>
                  <th>Harga Jual Satuan</th>
                  <th>Stok</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="dp-empty">
                      {products.length === 0
                        ? 'Belum ada produk. Verifikasi nota untuk menambah produk.'
                        : 'Tidak ada produk yang cocok dengan pencarian atau kategori.'}
                    </td>
                  </tr>
                )}
                {filtered.map((p) => {
                  const categoryLabel = p.kategori?.trim() || 'Belum dikategori';
                  const isMutedCategory = !p.kategori?.trim() || categoryLabel === 'Lainnya';
                  return (
                    <tr key={p.id} className="dp-row">
                      <td title={p.itemName}>{p.itemName}</td>
                      <td>
                        <span className={`dp-category-badge ${isMutedCategory ? 'dp-category-badge--muted' : ''}`}>
                          {categoryLabel}
                        </span>
                      </td>
                      <td className="dp-invoice-price">{formatInvoicePrice(p.invoicePrice)}</td>
                      <td>{formatRupiah(p.hargaBeli)}</td>
                      <td>{formatRupiah(p.hargaJual)}</td>
                      <td>{p.stok}</td>
                      <td className="dp-action-cell">
                        <button
                          type="button"
                          className="dp-action-btn"
                          onClick={(e) => {
                            setActiveMenuId(p.id);
                            setMenuAnchor(e.currentTarget);
                          }}
                          aria-label={`Aksi produk ${p.itemName}`}
                        >
                          <img src={aksiIcon} alt="" />
                        </button>
                        {activeMenuId === p.id && (
                          <ProductActionsMenu
                            product={p}
                            anchorEl={menuAnchor}
                            onClose={() => setActiveMenuId(null)}
                            onEdit={setEditingProduct}
                            onKadaluarsa={setExpiredProduct}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && isMobile && filtered.length === 0 && (
          <div className="dp-empty">
            {products.length === 0
              ? 'Belum ada produk. Verifikasi nota untuk menambah produk.'
              : 'Tidak ada produk yang cocok dengan pencarian atau kategori.'}
          </div>
        )}

        {!isLoading && isMobile && filtered.length > 0 && (
          <div className="dp-card-list">
            {filtered.map((p) => {
              const categoryLabel = p.kategori?.trim() || 'Belum dikategori';
              const isMutedCategory = !p.kategori?.trim() || categoryLabel === 'Lainnya';
              return (
                <div key={p.id} className="dp-product-card">
                  <div className="dp-product-card-header">
                    <div>
                      <strong>{p.itemName}</strong>
                      <div style={{ marginTop: '4px' }}>
                        <span className={`dp-category-badge ${isMutedCategory ? 'dp-category-badge--muted' : ''}`}>
                          {categoryLabel}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="dp-action-btn"
                      onClick={(e) => {
                        setActiveMenuId(p.id);
                        setMenuAnchor(e.currentTarget);
                      }}
                      aria-label={`Aksi produk ${p.itemName}`}
                    >
                      <img src={aksiIcon} alt="" />
                    </button>
                  </div>
                  <div className="dp-product-card-row">
                    <span>Harga Beli Nota</span>
                    <span>{formatInvoicePrice(p.invoicePrice)}</span>
                  </div>
                  <div className="dp-product-card-row">
                    <span>Harga Beli Satuan</span>
                    <span>{formatRupiah(p.hargaBeli)}</span>
                  </div>
                  <div className="dp-product-card-row">
                    <span>Harga Jual Satuan</span>
                    <span>{formatRupiah(p.hargaJual)}</span>
                  </div>
                  <div className="dp-product-card-row">
                    <span>Stok</span>
                    <span>{p.stok}</span>
                  </div>
                  {activeMenuId === p.id && (
                    <ProductActionsMenu
                      product={p}
                      anchorEl={menuAnchor}
                      onClose={() => setActiveMenuId(null)}
                      onEdit={setEditingProduct}
                      onKadaluarsa={setExpiredProduct}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* key={product?.id}: remount saat produk yang diedit berganti, reset state form tanpa useEffect. */}
      <EditProdukModal
        key={editingProduct?.id ?? 'edit-none'}
        product={editingProduct}
        onClose={() => setEditingProduct(null)}
        onSave={handleSaveEdit}
        isSaving={isSavingEdit}
        onRequestDelete={handleRequestDeleteProduct}
      />

      <BarangKadaluarsaModal
        key={expiredProduct?.id ?? 'expired-none'}
        product={expiredProduct}
        onClose={() => setExpiredProduct(null)}
        onConfirm={handleConfirmExpired}
        isSaving={isSavingExpired}
      />

      <ConfirmModal
        isOpen={!!productToDelete}
        title="Hapus Produk?"
        message={`Yakin ingin menghapus produk "${productToDelete?.itemName}"? Produk yang sudah dihapus tidak dapat dikembalikan.`}
        onCancel={() => setProductToDelete(null)}
        onConfirm={handleConfirmDeleteProduct}
        confirmLabel="Ya, Hapus"
        isLoading={isDeletingProduct}
      />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
