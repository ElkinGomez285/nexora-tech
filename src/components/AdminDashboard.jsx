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

function isPasswordRecovery() {
  return new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery'
}

function slugify(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

export default function AdminDashboard({ onClose, onCatalogUpdate, onDiscountUpdate }) {
  const [session, setSession] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [recoveryMode, setRecoveryMode] = useState(isPasswordRecovery)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [products, setProducts] = useState([])
  const [orders, setOrders] = useState([])
  const [visitStats, setVisitStats] = useState({ today: 0, month: 0, total: 0 })
  const [discountRules, setDiscountRules] = useState([])
  const [discountJson, setDiscountJson] = useState('')
  const [productForm, setProductForm] = useState(emptyProduct)
  const [section, setSection] = useState('orders')
  const [loading, setLoading] = useState(false)
  const [sendingRecovery, setSendingRecovery] = useState(false)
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
    const syncRecoveryMode = () => setRecoveryMode(isPasswordRecovery())
    window.addEventListener('hashchange', syncRecoveryMode)
    return () => window.removeEventListener('hashchange', syncRecoveryMode)
  }, [])

  useEffect(() => {
    if (!supabase || !session || recoveryMode) return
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
  }, [session, recoveryMode, onCatalogUpdate, onDiscountUpdate])

  const signIn = async (event) => {
    event.preventDefault()
    if (!supabase) return
    setLoading(true)
    setError('')
    setNotice('')
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (signInError) {
        setError(signInError.code === 'invalid_credentials'
          ? 'El correo o la contraseña no coinciden. Revisa los datos e inténtalo otra vez.'
          : signInError.message)
      }
    } catch (signInError) {
      setError(signInError.message || 'No se pudo iniciar sesión. Inténtalo de nuevo.')
    } finally {
      setLoading(false)
    }
  }

  const sendPasswordRecovery = async () => {
    if (!supabase) return
    if (!email.trim()) {
      setError('Escribe tu correo para enviarte el enlace de recuperación.')
      document.getElementById('admin-email')?.focus()
      return
    }
    setSendingRecovery(true)
    setError('')
    setNotice('')
    try {
      const redirectTo = `${window.location.origin}${window.location.pathname}`
      const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo })
      if (recoveryError) throw recoveryError
      setNotice('Si el correo está registrado, recibirás un enlace para crear una contraseña nueva. Revisa también el correo no deseado.')
    } catch (recoveryError) {
      setError(recoveryError.status === 429 || /rate limit/i.test(recoveryError.message)
        ? 'Se alcanzó el límite temporal de correos. Espera un poco y vuelve a intentarlo; revisa también Spam.'
        : recoveryError.message || 'No se pudo enviar el enlace. Inténtalo de nuevo.')
    } finally {
      setSendingRecovery(false)
    }
  }

  const updatePassword = async (event) => {
    event.preventDefault()
    if (!supabase) return
    if (newPassword.length < 10) {
      setError('Usa una contraseña de al menos 10 caracteres.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Las contraseñas no coinciden.')
      return
    }
    setLoading(true)
    setError('')
    setNotice('')
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword })
      if (updateError) {
        const message = /auth session missing/i.test(updateError.message)
          ? 'El enlace de recuperación no es válido o ya venció. Solicita uno nuevo desde el inicio de sesión.'
          : updateError.message
        throw new Error(message)
      }
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) throw signOutError
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#admin`)
      setRecoveryMode(false)
      setNewPassword('')
      setConfirmPassword('')
      setNotice('Contraseña guardada. Inicia sesión con tu nueva contraseña.')
    } catch (updateError) {
      setError(updateError.message || 'No se pudo actualizar la contraseña. Solicita un enlace nuevo.')
    } finally {
      setLoading(false)
    }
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

  const authScreen = !session || recoveryMode

  return (
    <div className={`admin-screen${authScreen ? ' admin-screen-auth' : ''}`} role="dialog" aria-modal="true" aria-labelledby="admin-title">
      <div className={`admin-panel${authScreen ? ' admin-panel-login' : ''}`}>
        <header className={`admin-topbar${authScreen ? ' admin-topbar-auth' : ''}`}>
          <div className="admin-brand-lockup">
            <span className="admin-brand-mark" aria-hidden="true">N</span>
            <div><span>NEXORA TECH</span><h1 id="admin-title">Administración</h1></div>
          </div>
          {session && <button className="admin-signout" onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>}
          <button className="admin-close" onClick={onClose}>Volver a la tienda</button>
        </header>

        {authScreen && (
          <div className="admin-auth-layout">
            <aside className="admin-auth-welcome">
              <span className="admin-auth-kicker">TU ESPACIO DE TRABAJO</span>
              <h2>Todo NEXORA.<br /><em>En un solo lugar.</em></h2>
              <p>Administra tu tienda con claridad: revisa solicitudes, actualiza productos y conoce cómo crece tu catálogo.</p>
              <ul className="admin-auth-highlights">
                <li><span aria-hidden="true">✓</span> Pedidos y coordinación de entregas</li>
                <li><span aria-hidden="true">✓</span> Productos, precios y promociones</li>
                <li><span aria-hidden="true">✓</span> Estadísticas de visitas a la tienda</li>
              </ul>
              <div className="admin-auth-note">
                <span aria-hidden="true">✦</span>
                <p>Un panel sencillo para mantener tu negocio en movimiento.</p>
              </div>
              <div className="admin-auth-orbit admin-auth-orbit-one" />
              <div className="admin-auth-orbit admin-auth-orbit-two" />
            </aside>

            {recoveryMode ? (
              <form className="admin-login" onSubmit={updatePassword}>
                <div className="admin-login-symbol" aria-hidden="true">↻</div>
                <span className="admin-login-eyebrow">RECUPERACIÓN SEGURA</span>
                <h2>Crea una contraseña nueva</h2>
                <p>Elige una contraseña segura de al menos 10 caracteres para proteger el panel.</p>
                <label htmlFor="admin-new-password">Nueva contraseña</label>
                <div className="admin-password-field">
                  <input id="admin-new-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={10} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>{showPassword ? 'Ocultar' : 'Mostrar'}</button>
                </div>
                <label htmlFor="admin-confirm-password">Confirma la contraseña</label>
                <input id="admin-confirm-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={10} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
                <button className="admin-login-submit" disabled={loading}>{loading ? 'Guardando…' : 'Guardar contraseña'} <span aria-hidden="true">→</span></button>
                {error && <p className="admin-auth-feedback is-error" role="alert">{error}</p>}
                {notice && <p className="admin-auth-feedback is-success" role="status">{notice}</p>}
              </form>
            ) : !session && (
              <form className="admin-login" onSubmit={signIn}>
                <div className="admin-login-symbol" aria-hidden="true">N</div>
                <span className="admin-login-eyebrow">ACCESO ADMINISTRADOR</span>
                <h2>Qué bueno tenerte de vuelta</h2>
                <p>Ingresa con el correo y la contraseña de tu cuenta administradora.</p>
                <label htmlFor="admin-email">Correo electrónico</label>
                <input id="admin-email" type="email" autoComplete="username" inputMode="email" placeholder="tu-correo@ejemplo.com" required value={email} onChange={(event) => setEmail(event.target.value)} />
                <label htmlFor="admin-password">Contraseña</label>
                <div className="admin-password-field">
                  <input id="admin-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Tu contraseña" required value={password} onChange={(event) => setPassword(event.target.value)} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>{showPassword ? 'Ocultar' : 'Mostrar'}</button>
                </div>
                <button className="admin-forgot-password" type="button" onClick={sendPasswordRecovery} disabled={sendingRecovery}>{sendingRecovery ? 'Enviando enlace…' : '¿Olvidaste tu contraseña? Enviar enlace'}</button>
                <button className="admin-login-submit" disabled={loading || sendingRecovery}>{loading ? 'Ingresando…' : 'Ingresar al panel'} <span aria-hidden="true">→</span></button>
                {error && <p className="admin-auth-feedback is-error" role="alert">{error}</p>}
                {notice && <p className="admin-auth-feedback is-success" role="status">{notice}</p>}
                <div className="admin-login-security"><span aria-hidden="true">▣</span> Acceso privado protegido por Supabase</div>
              </form>
            )}
          </div>
        )}

        {session && isAdmin && !recoveryMode && (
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
        {!authScreen && error && <p className="admin-error" role="alert">{error}</p>}
        {!authScreen && notice && <p className="admin-notice" role="status">{notice}</p>}
      </div>
    </div>
  )
}
