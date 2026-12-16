import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import './AdminDashboard.css'

const emptyProduct = {
  id: '',
  name: '',
  price: '',
  category: 'Accesorios tecnológicos',
  summary: '',
  description: '',
  image: '',
  featured: false,
  published: true,
  giftJson: '',
}

const statusNames = {
  requested: 'Solicitud recibida',
  confirmed: 'Confirmado por WhatsApp',
  scheduled: 'Entrega programada',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
}

function slugify(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

export default function AdminDashboard({ onClose, onCatalogUpdate, onDiscountUpdate }) {
  const [session, setSession] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [products, setProducts] = useState([])
  const [orders, setOrders] = useState([])
  const [visitStats, setVisitStats] = useState({ today: 0, month: 0, total: 0 })
  const [discountRules, setDiscountRules] = useState([])
  const [discountJson, setDiscountJson] = useState('')
  const [productForm, setProductForm] = useState(emptyProduct)
  const [section, setSection] = useState('orders')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [deliveryDates, setDeliveryDates] = useState({})

  useEffect(() => {
    if (!supabase) return undefined

    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) setError(sessionError.message)
      setSession(data?.session ?? null)
    })
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setIsAdmin(false)
    })
    return () => authListener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !session) return
    let active = true

    const load = async () => {
      const membership = await supabase.from('admin_users')
        .select('user_id').eq('user_id', session.user.id).maybeSingle()
      if (membership.error) throw membership.error
      if (!membership.data) {
        await supabase.auth.signOut()
        throw new Error('Esta cuenta no tiene acceso de administrador.')
      }

      const [productResponse, orderResponse, settingsResponse] = await Promise.all([
        supabase.from('products').select('*').order('name'),
        supabase.from('orders').select('*').order('created_at', { ascending: false }),
        supabase.from('store_settings').select('setting_value').eq('setting_key', 'discount_rules').maybeSingle(),
      ])
      if (productResponse.error) throw productResponse.error
      if (orderResponse.error) throw orderResponse.error
      if (settingsResponse.error) throw settingsResponse.error
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Guayaquil',
      }).format(new Date())
      const monthStart = `${today.slice(0, 7)}-01`
      const [todayVisits, monthVisits, allVisits] = await Promise.all([
        supabase.from('store_visits').select('visit_day', { count: 'exact', head: true }).eq('visit_day', today),
        supabase.from('store_visits').select('visit_day', { count: 'exact', head: true }).gte('visit_day', monthStart).lte('visit_day', today),
        supabase.from('store_visits').select('visit_day', { count: 'exact', head: true }),
      ])
      if (todayVisits.error) throw todayVisits.error
      if (monthVisits.error) throw monthVisits.error
      if (allVisits.error) throw allVisits.error
      if (!active) return
      setIsAdmin(true)
      setProducts(productResponse.data ?? [])
      setOrders(orderResponse.data ?? [])
      setVisitStats({
        today: todayVisits.count ?? 0,
        month: monthVisits.count ?? 0,
        total: allVisits.count ?? 0,
      })
      const rules = settingsResponse.data?.setting_value ?? [
        { minimumQuantity: 2, percentage: 5 },
        { minimumQuantity: 3, percentage: 8 },
        { minimumQuantity: 4, percentage: 10, maximum: 10 },
      ]
      setDiscountRules(rules)
      setDiscountJson(JSON.stringify(rules, null, 2))
      onCatalogUpdate(productResponse.data ?? [])
      onDiscountUpdate(rules)
    }

    load()
      .catch((loadError) => {
        if (active) setError(loadError.message || 'No se pudo cargar el panel.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [session, onCatalogUpdate, onDiscountUpdate])

  const signIn = async (event) => {
    event.preventDefault()
    if (!supabase) return
    setLoading(true)
    setError('')
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError) setError(signInError.message)
    setLoading(false)
  }

  const saveProduct = async (event) => {
    event.preventDefault()
    if (!supabase) return
    setError('')
    try {
      const gift = productForm.giftJson.trim() ? JSON.parse(productForm.giftJson) : null
      const row = {
        id: productForm.id || slugify(productForm.name),
        name: productForm.name.trim(),
        price: Number(productForm.price),
        category: productForm.category.trim(),
        summary: productForm.summary.trim(),
        description: productForm.description.trim(),
        image: productForm.image.trim(),
        featured: productForm.featured,
        published: productForm.published,
        gift,
        updated_at: new Date().toISOString(),
      }
      if (!row.id || !row.name || !row.category || !Number.isFinite(row.price) || row.price < 0) {
        throw new Error('Revisa el nombre, categoría y precio del producto.')
      }
      const { error: saveError } = await supabase.from('products').upsert(row)
      if (saveError) throw saveError
      const { data, error: reloadError } = await supabase.from('products').select('*').order('name')
      if (reloadError) throw reloadError
      setProducts(data ?? [])
      onCatalogUpdate(data ?? [])
      setProductForm(emptyProduct)
      setNotice('Producto guardado.')
    } catch (saveError) {
      setError(saveError.message || 'No se pudo guardar el producto.')
    }
  }

  const editProduct = (product) => setProductForm({
    ...product,
    price: String(product.price),
    giftJson: product.gift ? JSON.stringify(product.gift, null, 2) : '',
  })

  const saveDiscounts = async (event) => {
    event.preventDefault()
    if (!supabase) return
    setError('')
    try {
      const rules = JSON.parse(discountJson)
      if (!Array.isArray(rules) || rules.some((rule) =>
        !Number.isInteger(Number(rule.minimumQuantity)) ||
        Number(rule.minimumQuantity) < 2 ||
        !Number.isFinite(Number(rule.percentage)) ||
        Number(rule.percentage) < 0 ||
        Number(rule.percentage) > 10)) {
        throw new Error('Usa reglas válidas y descuentos entre 0% y 10%.')
      }
      const { error: saveError } = await supabase.from('store_settings').upsert({
        setting_key: 'discount_rules',
        setting_value: rules,
        updated_at: new Date().toISOString(),
      })
      if (saveError) throw saveError
      setDiscountRules(rules)
      onDiscountUpdate(rules)
      setNotice('Descuentos actualizados.')
    } catch (saveError) {
      setError(saveError.message || 'No se pudieron guardar los descuentos.')
    }
  }

  const saveDelivery = async (order, deliveryDate) => {
    if (!supabase) return
    if (!deliveryDate) {
      setError('Selecciona el viernes o sábado de entrega.')
      return
    }
    const [year, month, day] = deliveryDate.split('-').map(Number)
    const deliveryDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
    if (![5, 6].includes(deliveryDay)) {
      setError('Las entregas se programan únicamente viernes o sábado.')
      return
    }
    const reminderAt = new Date(`${deliveryDate}T09:00:00-05:00`)
    reminderAt.setTime(reminderAt.getTime() - 24 * 60 * 60 * 1000)
    const updates = {
      delivery_date: deliveryDate,
      status: 'scheduled',
      reminder_at: order.email_reminder_consent ? reminderAt.toISOString() : null,
      reminder_claimed_at: null,
      reminder_sent_at: null,
    }
    const { error: updateError } = await supabase.from('orders').update(updates).eq('id', order.id)
    if (updateError) {
      setError(updateError.message)
      return
    }
    setOrders((current) => current.map((item) => item.id === order.id ? { ...item, ...updates } : item))
    setNotice('Entrega programada. Si el cliente aceptó el recordatorio, su correo se enviará 24 horas antes.')
    setError('')
  }

  const updateOrderStatus = async (order, status) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('orders').update({ status }).eq('id', order.id)
    if (updateError) {
      setError(updateError.message)
      return
    }
    setOrders((current) => current.map((item) => item.id === order.id ? { ...item, status } : item))
  }

  if (!supabase) {
    return (
      <div className="admin-screen" role="dialog" aria-modal="true" aria-labelledby="admin-title">
        <div className="admin-panel">
          <button className="admin-close" onClick={onClose}>Volver a la tienda</button>
          <h1 id="admin-title">Panel de administración</h1>
          <p>Configura primero Supabase. Sigue la guía incluida en README.md, añade la URL y la clave pública en variables de entorno y despliega de nuevo.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="admin-screen" role="dialog" aria-modal="true" aria-labelledby="admin-title">
      <div className="admin-panel">
        <header className="admin-topbar">
          <div><span>NEXORA TECH</span><h1 id="admin-title">Administración</h1></div>
          {session && <button className="admin-signout" onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>}
          <button className="admin-close" onClick={onClose}>Volver a la tienda</button>
        </header>

        {!session && (
          <form className="admin-login" onSubmit={signIn}>
            <h2>Acceso administrador</h2>
            <p>Usa la cuenta creada en Supabase. No se usa una contraseña compartida ni guardada en el código.</p>
            <label>Correo<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>Contraseña<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <button disabled={loading}>{loading ? 'Ingresando…' : 'Ingresar'}</button>
          </form>
        )}

        {session && isAdmin && (
          <>
            <nav className="admin-tabs">
              <button className={section === 'orders' ? 'active' : ''} onClick={() => setSection('orders')}>Pedidos ({orders.length})</button>
              <button className={section === 'products' ? 'active' : ''} onClick={() => setSection('products')}>Productos ({products.length})</button>
              <button className={section === 'discounts' ? 'active' : ''} onClick={() => setSection('discounts')}>Descuentos</button>
              <button className={section === 'visits' ? 'active' : ''} onClick={() => setSection('visits')}>Visitas</button>
            </nav>

            {section === 'visits' && (
              <section className="admin-section">
                <h2>Alcance aproximado de la tienda</h2>
                <p className="admin-help">Conteo anónimo de navegadores distintos por día. Un mismo navegador puede contarse de nuevo otro día; no representa personas exactas ni registra nombres, correos o direcciones IP.</p>
                <div className="visit-metrics">
                  <article><span>Hoy</span><strong>{visitStats.today}</strong><small>navegadores estimados</small></article>
                  <article><span>Este mes</span><strong>{visitStats.month}</strong><small>visitas navegador/día</small></article>
                  <article><span>Acumulado</span><strong>{visitStats.total}</strong><small>visitas navegador/día</small></article>
                </div>
              </section>
            )}

            {section === 'orders' && (
              <section className="admin-section">
                <h2>Pedidos que solicitaron recordatorio</h2>
                <p className="admin-help">Solo se guardan aquí los pedidos para los que el cliente aceptó recibir un recordatorio por correo. Las entregas se programan viernes o sábado.</p>
                {orders.length === 0 && <p>No hay pedidos con recordatorio consentido todavía.</p>}
                <div className="admin-orders">
                  {orders.map((order) => (
                    <article className="admin-order" key={order.id}>
                      <div className="order-heading">
                        <div><strong>{order.customer_name || 'Cliente'}</strong><small>{new Date(order.created_at).toLocaleString('es-EC')}</small></div>
                        <span className={`order-status ${order.status}`}>{statusNames[order.status] || order.status}</span>
                      </div>
                      <p><b>Correo:</b> {order.email} {order.phone && <span>· <b>Teléfono:</b> {order.phone}</span>}</p>
                      <p><b>Pedido:</b> {(order.items || []).map((item) => `${item.name} x${item.quantity}`).join(', ')}</p>
                      <p><b>Total informativo:</b> ${Number(order.total).toFixed(2)}</p>
                      <div className="order-schedule">
                        <label>Entrega (viernes/sábado)
                          <input
                            type="date"
                            value={deliveryDates[order.id] ?? order.delivery_date ?? ''}
                            onChange={(event) => setDeliveryDates((current) => ({ ...current, [order.id]: event.target.value }))}
                          />
                        </label>
                        <button onClick={() => saveDelivery(order, deliveryDates[order.id] || order.delivery_date)}>Guardar fecha</button>
                      </div>
                      <p className="reminder-state">
                        {order.reminder_sent_at ? 'Recordatorio por correo enviado' :
                          order.email_reminder_consent ? 'Recordatorio consentido; se enviará 24 h antes de la fecha programada' :
                            'Sin consentimiento para correo automático'}
                      </p>
                      <label className="status-select">Estado
                        <select value={order.status} onChange={(event) => updateOrderStatus(order, event.target.value)}>
                          {Object.entries(statusNames).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                        </select>
                      </label>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {section === 'products' && (
              <section className="admin-section admin-product-layout">
                <form className="admin-product-form" onSubmit={saveProduct}>
                  <h2>{productForm.id ? 'Editar producto' : 'Agregar producto'}</h2>
                  <label>Nombre<input required value={productForm.name} onChange={(event) => setProductForm({ ...productForm, name: event.target.value })} /></label>
                  <label>Precio USD<input required min="0" step="0.01" type="number" value={productForm.price} onChange={(event) => setProductForm({ ...productForm, price: event.target.value })} /></label>
                  <label>Categoría<input required value={productForm.category} onChange={(event) => setProductForm({ ...productForm, category: event.target.value })} /></label>
                  <label>Resumen breve<input value={productForm.summary} onChange={(event) => setProductForm({ ...productForm, summary: event.target.value })} /></label>
                  <label>Descripción<textarea value={productForm.description} onChange={(event) => setProductForm({ ...productForm, description: event.target.value })} /></label>
                  <label>Ruta de imagen<input placeholder="/assets/foto.jpeg" value={productForm.image} onChange={(event) => setProductForm({ ...productForm, image: event.target.value })} /></label>
                  <label>Regalo en formato JSON<textarea placeholder='{"minimumQuantity":2,"name":"Regalo","label":"Texto promocional"}' value={productForm.giftJson} onChange={(event) => setProductForm({ ...productForm, giftJson: event.target.value })} /></label>
                  <label className="admin-check"><input type="checkbox" checked={productForm.featured} onChange={(event) => setProductForm({ ...productForm, featured: event.target.checked })} /> Destacado</label>
                  <label className="admin-check"><input type="checkbox" checked={productForm.published} onChange={(event) => setProductForm({ ...productForm, published: event.target.checked })} /> Publicado</label>
                  <div className="admin-form-actions"><button>Guardar producto</button><button type="button" className="secondary-admin" onClick={() => setProductForm(emptyProduct)}>Limpiar</button></div>
                </form>
                <div className="admin-product-list">
                  <h2>Catálogo ({products.length})</h2>
                  {products.map((product) => (
                    <article key={product.id}>
                      <img src={product.image.startsWith('http') ? product.image : `${import.meta.env.BASE_URL}${product.image.replace(/^\/+/, '')}`} alt="" />
                      <div><strong>{product.name}</strong><small>${Number(product.price).toFixed(2)} · {product.published ? 'Publicado' : 'Oculto'}</small></div>
                      <button onClick={() => editProduct(product)}>Editar</button>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {section === 'discounts' && (
              <section className="admin-section">
                <form className="admin-discount-form" onSubmit={saveDiscounts}>
                  <h2>Descuentos por cantidad</h2>
                  <p className="admin-help">Configura reglas JSON. El máximo aceptado es 10% para proteger el margen acordado.</p>
                  <textarea rows="9" value={discountJson} onChange={(event) => setDiscountJson(event.target.value)} />
                  <button>Guardar descuentos</button>
                  <p>{discountRules.length} niveles configurados.</p>
                </form>
              </section>
            )}
          </>
        )}

        {loading && session && <p className="admin-loading">Cargando panel…</p>}
        {error && <p className="admin-error" role="alert">{error}</p>}
        {notice && <p className="admin-notice" role="status">{notice}</p>}
      </div>
    </div>
  )
}
