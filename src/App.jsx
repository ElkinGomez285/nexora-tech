import { useEffect, useMemo, useState } from 'react'
import { discountRules as defaultDiscountRules, products as defaultProducts } from './data/products'
import { getAssetUrl, supabase } from './lib/supabase'
import AdminDashboard from './components/AdminDashboard'
import './App.css'

const WHATSAPP_NUMBER = '593986289620'
const money = (value) => `$${value.toFixed(2)}`

function App() {
  const [products, setProducts] = useState(defaultProducts)
  const [discountRules, setDiscountRules] = useState(defaultDiscountRules)
  const [cart, setCart] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('nexora-cart')) || {}
    } catch {
      return {}
    }
  })
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('Todos')
  const [cartOpen, setCartOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [orderError, setOrderError] = useState('')
  const [customer, setCustomer] = useState({
    name: '',
    email: '',
    phone: '',
    city: '',
    address: '',
    reference: '',
    emailReminderConsent: false,
  })
  const [quantities, setQuantities] = useState({})

  useEffect(() => {
    localStorage.setItem('nexora-cart', JSON.stringify(cart))
  }, [cart])

  useEffect(() => {
    const syncAdminRoute = () => {
      const hashParams = new URLSearchParams(window.location.hash.slice(1))
      const isRecovery = hashParams.get('type') === 'recovery'
      setAdminOpen(window.location.hash === '#admin' || isRecovery)
    }
    syncAdminRoute()
    window.addEventListener('hashchange', syncAdminRoute)
    return () => window.removeEventListener('hashchange', syncAdminRoute)
  }, [])

  useEffect(() => {
    try {
      if (localStorage.getItem('nexora-feedback-hidden') === 'true') return undefined
    } catch (error) {
      console.error('No se pudo leer la preferencia del mensaje de opinión:', error)
    }
    const timer = window.setTimeout(() => setFeedbackOpen(true), 12000)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!supabase) return undefined
    const visitDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Guayaquil',
    }).format(new Date())
    let visitorId
    try {
      const savedVisit = JSON.parse(localStorage.getItem('nexora-visitor') || 'null')
      visitorId = savedVisit?.day === visitDay ? savedVisit.id : crypto.randomUUID()
      localStorage.setItem('nexora-visitor', JSON.stringify({ day: visitDay, id: visitorId }))
    } catch (error) {
      console.error('No se pudo guardar el identificador diario anónimo:', error)
      visitorId = crypto.randomUUID()
    }

    supabase.from('store_visits')
      .insert({ visit_day: visitDay, visitor_id: visitorId })
      .then(({ error }) => {
        if (error && error.code !== '23505') {
          console.error('No se pudo registrar la visita anónima:', error)
        }
      })
      .catch((error) => console.error('No se pudo registrar la visita anónima:', error))
    return undefined
  }, [])

  useEffect(() => {
    if (!supabase) return undefined
    let active = true
    Promise.all([
      supabase.from('products').select('*').eq('published', true).order('name'),
      supabase.from('store_settings').select('setting_value').eq('setting_key', 'discount_rules').maybeSingle(),
    ]).then(([productResult, settingsResult]) => {
      if (productResult.error) throw productResult.error
      if (settingsResult.error) throw settingsResult.error
      if (!active) return
      if (productResult.data?.length) setProducts(productResult.data)
      if (Array.isArray(settingsResult.data?.setting_value)) setDiscountRules(settingsResult.data.setting_value)
      setCatalogError('')
    }).catch((error) => {
      if (active) setCatalogError(`No se pudo actualizar el catálogo desde el servidor: ${error.message}`)
    })
    return () => { active = false }
  }, [])

  const getDiscount = (quantity) => {
    const rule = discountRules
      .filter((item) => quantity >= Number(item.minimumQuantity))
      .sort((first, second) => Number(second.minimumQuantity) - Number(first.minimumQuantity))[0]
    if (!rule) return 0
    return Math.max(0, Math.min(10, Number(rule.percentage), Number(rule.maximum ?? 10)))
  }

  const categories = ['Todos', ...new Set(products.map((product) => product.category))]
  const filteredProducts = useMemo(() => products.filter((product) => {
    const matchesCategory = category === 'Todos' || product.category === category
    const matchesSearch = `${product.name} ${product.description}`.toLowerCase().includes(search.toLowerCase())
    return matchesCategory && matchesSearch
  }), [category, products, search])

  const cartItems = products.filter((product) => cart[product.id]).map((product) => {
    const quantity = cart[product.id]
    const discountRate = getDiscount(quantity)
    const subtotal = product.price * quantity
    const discount = subtotal * discountRate / 100
    const gift = product.gift && quantity >= product.gift.minimumQuantity ? product.gift.name : null
    return { ...product, quantity, discountRate, subtotal, discount, total: subtotal - discount, gift }
  })

  const subtotal = cartItems.reduce((sum, item) => sum + item.subtotal, 0)
  const discount = cartItems.reduce((sum, item) => sum + item.discount, 0)
  const total = subtotal - discount
  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0)

  const setQuantity = (id, quantity) => {
    setQuantities((current) => ({ ...current, [id]: Math.max(1, quantity) }))
  }

  const addToCart = (product) => {
    const quantity = quantities[product.id] || 1
    setCart((current) => ({ ...current, [product.id]: (current[product.id] || 0) + quantity }))
  }

  const updateCart = (id, quantity) => {
    setCart((current) => {
      if (quantity < 1) {
        const next = { ...current }
        delete next[id]
        return next
      }
      return { ...current, [id]: quantity }
    })
  }

  const orderMessage = () => {
    const lines = [
      'Hola, NEXORA TECH. Quiero realizar el siguiente pedido:',
      '',
      `Nombre: ${customer.name || 'No proporcionado'}`,
      `Correo: ${customer.email || 'No proporcionado'}`,
      `Teléfono: ${customer.phone || 'No proporcionado'}`,
      `Ciudad: ${customer.city || 'No proporcionada'}`,
      `Dirección: ${customer.address || 'No proporcionada'}`,
      `Referencia: ${customer.reference || 'No proporcionada'}`,
      '',
      'PRODUCTOS:',
      ...cartItems.flatMap((item) => [
        `- ${item.name}`,
        `Cantidad: ${item.quantity}`,
        `Precio unitario: ${money(item.price)}`,
        `Descuento aplicado: ${item.discountRate}% (${money(item.discount)})`,
        item.gift ? `Regalo: ${item.gift}` : '',
      ].filter(Boolean)),
      '',
      'RESUMEN:',
      `Subtotal: ${money(subtotal)}`,
      `Descuento: ${money(discount)}`,
      `Total: ${money(total)}`,
      '',
      'Entregas coordinadas para viernes o sábado, sujetas a confirmación de disponibilidad.',
      '¿Buscas otro accesorio? También puedes consultarnos por otros productos tecnológicos.',
      'Quisiera confirmar disponibilidad y coordinar la entrega.',
    ]
    return encodeURIComponent(lines.join('\n'))
  }

  const downloadPDF = async () => {
    const { jsPDF } = await import('jspdf')
    const pdf = new jsPDF()
    pdf.setFillColor(5, 23, 48)
    pdf.rect(0, 0, 210, 38, 'F')
    pdf.setTextColor(255, 255, 255)
    pdf.setFontSize(20)
    pdf.text('NEXORA TECH', 105, 18, { align: 'center' })
    pdf.setFontSize(10)
    pdf.text('TECNOLOGIA QUE TE ACOMPANA.', 105, 27, { align: 'center' })
    pdf.setTextColor(20, 20, 20)
    pdf.setFontSize(9)
    pdf.text(`Fecha: ${new Date().toLocaleDateString('es-EC')}`, 12, 48)
    pdf.text('WhatsApp: +593 986 289 620', 12, 54)
    let y = 66
    cartItems.forEach((item) => {
      if (y > 245) {
        pdf.addPage()
        y = 20
      }
      pdf.setFontSize(11)
      pdf.setFont(undefined, 'bold')
      pdf.text(item.name, 12, y)
      pdf.setFont(undefined, 'normal')
      pdf.setFontSize(9)
      pdf.text(`Cantidad: ${item.quantity} | Unitario: ${money(item.price)} | Descuento: ${item.discountRate}%`, 12, y + 6)
      pdf.text(`Subtotal: ${money(item.subtotal)} | Total: ${money(item.total)}`, 12, y + 12)
      if (item.gift) pdf.text(`Regalo: ${item.gift}`, 12, y + 18)
      y += item.gift ? 26 : 20
    })
    pdf.setFillColor(235, 244, 255)
    pdf.rect(12, y + 3, 186, 27, 'F')
    pdf.setFontSize(11)
    pdf.text(`Subtotal: ${money(subtotal)}`, 16, y + 12)
    pdf.text(`Descuento: ${money(discount)}`, 16, y + 19)
    pdf.setFont(undefined, 'bold')
    pdf.text(`Total: ${money(total)}`, 16, y + 26)
    pdf.setFont(undefined, 'bold')
    pdf.setTextColor(180, 0, 0)
    pdf.text('DOCUMENTO INFORMATIVO – PEDIDO NO CONFIRMADO.', 105, 290, { align: 'center' })
    pdf.save('pedido-nexora-tech.pdf')
  }

  const buyByWhatsApp = async () => {
    setOrderError('')
    if (customer.emailReminderConsent && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) {
      setOrderError('Para activar el recordatorio, ingresa un correo válido.')
      return
    }

    const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${orderMessage()}`
    const whatsappWindow = window.open('about:blank', '_blank')
    if (whatsappWindow) whatsappWindow.opener = null

    try {
      if (customer.emailReminderConsent) {
        if (!supabase) {
          throw new Error('El recordatorio por correo aún no está configurado. Puedes continuar el pedido sin marcar la autorización de correo.')
        }
        const { error } = await supabase.from('orders').insert({
          customer_name: customer.name.trim(),
          email: customer.email.trim(),
          items: cartItems.map((item) => ({
            id: item.id,
            name: item.name,
            quantity: item.quantity,
            unitPrice: item.price,
            discount: item.discount,
            gift: item.gift,
          })),
          subtotal,
          discount,
          total,
          status: 'requested',
          email_reminder_consent: true,
        })
        if (error) throw error
      }
      if (whatsappWindow) whatsappWindow.location = whatsappUrl
      else window.location.assign(whatsappUrl)
    } catch (error) {
      if (whatsappWindow) whatsappWindow.close()
      setOrderError(`No se pudo registrar la solicitud para el recordatorio: ${error.message}`)
    }
  }

  const hideFeedback = () => {
    setFeedbackOpen(false)
    try {
      localStorage.setItem('nexora-feedback-hidden', 'true')
    } catch (error) {
      console.error('No se pudo guardar la preferencia para ocultar el mensaje:', error)
    }
  }

  const closeAdmin = () => {
    setAdminOpen(false)
    const isRecovery = new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery'
    if (window.location.hash === '#admin' || isRecovery) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#inicio`)
    }
  }

  return (
    <div className="app">
      <header className="header">
        <a className="brand" href="#inicio" aria-label="NEXORA TECH inicio">
          <span className="brand-mark">N</span>
          <span><strong>NEXORA</strong><small>TECH</small></span>
        </a>
        <button className="menu-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="Abrir menú" aria-expanded={menuOpen} aria-controls="main-navigation">☰</button>
        <nav className={menuOpen ? 'nav open' : 'nav'} id="main-navigation">
          <a href="#catalogo" onClick={() => setMenuOpen(false)}>Catálogo</a>
          <a href="#promociones" onClick={() => setMenuOpen(false)}>Promociones</a>
          <a href="#beneficios" onClick={() => setMenuOpen(false)}>Beneficios</a>
          <a href="#contacto" onClick={() => setMenuOpen(false)}>Pedidos especiales</a>
        </nav>
        <button className="cart-button" onClick={() => setCartOpen(true)} aria-label={`Abrir carrito, ${cartCount} productos`}>
          <span>Carrito</span><b>{cartCount}</b>
        </button>
      </header>

      <main>
        <section className="hero" id="inicio">
          <div className="hero-orbit hero-orbit-one" />
          <div className="hero-orbit hero-orbit-two" />
          <div className="hero-copy">
            <span className="eyebrow">TU TIENDA DE ACCESORIOS TECNOLÓGICOS</span>
            <div className="hero-wordmark" aria-label="NEXORA TECH">
              <span className="hero-symbol" aria-hidden="true">
                <svg viewBox="0 0 96 96" role="presentation">
                  <path d="M25 67V29l46 38V29" />
                  <circle cx="25" cy="24" r="5" />
                  <circle cx="71" cy="72" r="5" />
                  <path d="M18 77h60M18 19h12M66 77h12" />
                </svg>
              </span>
              <span className="hero-wordmark-text"><strong>NEXORA</strong><small>TECH</small></span>
            </div>
            <h1>Tecnología que te <em>acompaña.</em></h1>
            <p>Audífonos, cargadores y accesorios para tu día a día. Atención cercana, promociones claras y pedidos fáciles por WhatsApp.</p>
            <div className="hero-highlights">
              <span>Descuentos desde 2 unidades</span>
              <span>Entregas coordinadas viernes y sábado</span>
            </div>
            <div className="hero-actions">
              <a className="primary" href="#catalogo">Ver productos</a>
              <a className="secondary" href="#contacto">¿Buscas otro producto?</a>
            </div>
          </div>
        </section>

        <section className="catalog" id="catalogo">
          <div className="section-heading">
            <div><span>CATÁLOGO</span><h2>Encuentra tu próximo accesorio</h2></div>
            <div className="catalog-tools">
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar productos..." aria-label="Buscar productos" />
            </div>
          </div>
          {catalogError && <p className="catalog-error" role="status">{catalogError}</p>}
          <div className="category-row">
            {categories.map((item) => (
              <button className={category === item ? 'active' : ''} key={item} onClick={() => setCategory(item)}>{item}</button>
            ))}
          </div>
          <div className="product-grid">
            {filteredProducts.map((product) => {
              const quantity = quantities[product.id] || 1
              const discountRate = getDiscount(quantity)
              const subtotalPreview = product.price * quantity
              const finalPreview = subtotalPreview * (1 - discountRate / 100)
              return (
                <article className="product-card" key={product.id}>
                  {product.featured && <span className="tag featured-tag">Destacado</span>}
                  {product.gift && <span className="tag promo-tag">Promoción</span>}
                  <div className="product-image"><img src={getAssetUrl(product.image)} alt={product.name} /></div>
                  <div className="product-body">
                    <span className="category">{product.category}</span>
                    <h3>{product.name}</h3>
                    <p>{product.summary || product.description}</p>
                    <details className="product-details">
                      <summary>Descripción detallada</summary>
                      <p>{product.description}</p>
                    </details>
                    <div className={product.gift ? 'gift-note' : 'gift-note gift-placeholder'}>
                      {product.gift ? `🎁 ${product.gift.label}` : '\u00a0'}
                    </div>
                    <div className="price-line"><strong>{money(product.price)}</strong><small>USD</small></div>
                    <div className={discountRate > 0 ? 'saving' : 'saving saving-placeholder'}>
                      {discountRate > 0 ? `Ahorro: ${money(subtotalPreview - finalPreview)} · Total: ${money(finalPreview)}` : '\u00a0'}
                    </div>
                    <div className="quantity-row">
                      <label>Cantidad</label>
                      <div className="stepper">
                        <button onClick={() => setQuantity(product.id, quantity - 1)} disabled={quantity <= 1}>−</button>
                        <span>{quantity}</span>
                        <button onClick={() => setQuantity(product.id, quantity + 1)}>+</button>
                      </div>
                    </div>
                    <button className="add-button" onClick={() => addToCart(product)}>Agregar al carrito</button>
                    <a className="whatsapp-link" href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(`Hola, NEXORA TECH. Quiero consultar por ${product.name}.`)}`} target="_blank" rel="noreferrer">Consultar por WhatsApp</a>
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        <section className="promotions" id="promociones">
          <div className="promotion-card">
            <img src={getAssetUrl('/assets/airpods-3-pro-new.jpeg')} alt="Audífonos AirPods 3 Pro ANC" />
            <div>
              <span>PROMOCIÓN ESPECIAL</span>
              <h2>Compra 2 AirPods 3 Pro ANC</h2>
              <p>Recibe protectores de auriculares completamente gratis. Además, se activa el descuento por cantidad: 5% desde 2, 8% desde 3 y 10% desde 4 unidades.</p>
              <a href="#catalogo" className="primary">Aprovechar promoción</a>
            </div>
          </div>
        </section>

        <section className="benefits" id="beneficios">
          <article><b>01</b><h3>Atención directa</h3><p>Te ayudamos a consultar disponibilidad, resolver dudas y revisar las opciones de cada producto antes de pedir.</p></article>
          <article><b>02</b><h3>Entregas coordinadas</h3><p>Coordinamos las entregas para viernes o sábado. La fecha y disponibilidad se confirman directamente por WhatsApp.</p></article>
          <article><b>03</b><h3>Promociones claras</h3><p>Conoce el precio, descuento por cantidad y regalos aplicables antes de enviar tu solicitud de pedido.</p></article>
        </section>

        <section className="special-order" id="contacto">
          <div>
            <span>¿NO ENCUENTRAS LO QUE BUSCAS?</span>
            <h2>Cuéntanos qué producto necesitas.</h2>
            <p>Buscamos opciones de accesorios tecnológicos bajo consulta. Escríbenos el modelo o tipo de producto y te ayudaremos a revisar disponibilidad y precio, sin compromiso.</p>
          </div>
          <a className="primary" href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent('Hola, NEXORA TECH. Estoy interesado en consultar por un producto que no aparece en su catálogo. ¿Podrían ayudarme?')}`} target="_blank" rel="noreferrer">Solicitar información</a>
        </section>

        <section className="more-to-discover">
          <div>
            <span>¿TIENES ALGO EN MENTE?</span>
            <h2>También te ayudamos a encontrarlo.</h2>
            <p>Escríbenos el nombre, modelo o una foto del accesorio que buscas. Consultaremos disponibilidad y precio antes de que decidas; tu consulta no te compromete a comprar.</p>
          </div>
          <a className="primary" href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent('Hola, NEXORA TECH. Quiero consultar si pueden conseguir este producto:')}`} target="_blank" rel="noreferrer">Consultar otros productos</a>
        </section>
      </main>

      <footer>
        <div className="brand footer-brand"><span className="brand-mark">N</span><span><strong>NEXORA</strong><small>TECH</small></span></div>
        <p>TECNOLOGÍA QUE TE ACOMPAÑA.</p>
        <a href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noreferrer">+593 986 289 620</a>
      </footer>

      {feedbackOpen && (
        <aside className="feedback-prompt" aria-label="Opinión sobre la tienda">
          <button className="feedback-close" onClick={hideFeedback} aria-label="No mostrar más">×</button>
          <strong>¿Estás satisfecho con tu experiencia en NEXORA TECH?</strong>
          <p>Si quieres, cuéntanos qué te pareció o qué podemos mejorar.</p>
          <div className="feedback-actions">
            <a href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent('Hola, NEXORA TECH. Estoy satisfecho con mi experiencia en la tienda.')}`} target="_blank" rel="noreferrer" onClick={hideFeedback}>Sí, estoy satisfecho</a>
            <a href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent('Hola, NEXORA TECH. Quiero dejar un comentario o pedir ayuda:')}`} target="_blank" rel="noreferrer" onClick={hideFeedback}>Quiero comentar</a>
          </div>
          <button className="feedback-dismiss" onClick={hideFeedback}>No mostrar más</button>
        </aside>
      )}

      <a className="floating-whatsapp" href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noreferrer" aria-label="Abrir WhatsApp">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path fill="currentColor" d="M16.02 3.2A12.7 12.7 0 0 0 5.1 22.38L3.2 29l6.8-1.78A12.76 12.76 0 1 0 16.02 3.2Zm0 23.2c-2.02 0-4-.54-5.73-1.58l-.41-.24-4.03 1.06 1.08-3.93-.27-.42a10.44 10.44 0 1 1 9.36 5.11Zm5.73-7.82c-.31-.16-1.84-.91-2.13-1.02-.29-.11-.5-.16-.71.16-.21.31-.81 1.02-.99 1.23-.18.21-.37.23-.68.08-.32-.16-1.34-.49-2.55-1.56-.94-.84-1.57-1.88-1.75-2.2-.18-.31-.02-.48.14-.64.14-.14.32-.37.47-.55.16-.18.21-.31.32-.52.1-.21.05-.39-.03-.55-.08-.16-.71-1.7-.97-2.32-.25-.6-.51-.52-.71-.53l-.6-.01c-.21 0-.55.08-.84.39-.29.31-1.1 1.07-1.1 2.61s1.13 3.03 1.28 3.24c.16.21 2.22 3.39 5.37 4.75.75.32 1.33.51 1.79.65.75.24 1.43.2 1.97.12.6-.09 1.84-.75 2.1-1.49.26-.73.26-1.36.18-1.49-.08-.13-.29-.21-.6-.37Z" />
          <path fill="none" stroke="currentColor" strokeWidth="1.5" d="m3.3 28.9 1.9-6.5" />
        </svg>
      </a>

      {cartOpen && <div className="overlay" onClick={() => setCartOpen(false)} />}
      {cartOpen && <aside className="cart-drawer open" role="dialog" aria-modal="true" aria-labelledby="cart-title">
        <div className="cart-header"><h2 id="cart-title">Tu pedido</h2><button onClick={() => setCartOpen(false)} aria-label="Cerrar carrito">×</button></div>
        <div className="customer-fields">
          {[
            ['name', 'Nombre'],
            ['email', 'Correo electrónico (opcional)'],
            ['phone', 'Teléfono (opcional)'],
            ['city', 'Ciudad'],
            ['address', 'Dirección'],
            ['reference', 'Referencia'],
          ].map(([field, label]) => (
            <input key={field} type={field === 'email' ? 'email' : 'text'} value={customer[field]} onChange={(event) => setCustomer({ ...customer, [field]: event.target.value })} placeholder={label} />
          ))}
          <label className="reminder-consent">
            <input type="checkbox" checked={customer.emailReminderConsent} onChange={(event) => setCustomer({ ...customer, emailReminderConsent: event.target.checked })} />
            <span>Autorizo guardar mi correo y el resumen del pedido para recibir un recordatorio por email 24 horas antes de la entrega programada. No se enviará SMS.</span>
          </label>
        </div>
        <div className="cart-items">
          {cartItems.length === 0 ? <p className="empty">Tu carrito está vacío.</p> : cartItems.map((item) => (
            <article className="cart-item" key={item.id}>
              <img src={getAssetUrl(item.image)} alt="" />
              <div>
                <h3>{item.name}</h3>
                <p>{money(item.price)} c/u · Descuento {item.discountRate}%</p>
                {item.gift && <p className="cart-gift">🎁 Regalo: {item.gift}</p>}
                <div className="cart-controls">
                  <button onClick={() => updateCart(item.id, item.quantity - 1)}>−</button>
                  <span>{item.quantity}</span>
                  <button onClick={() => updateCart(item.id, item.quantity + 1)}>+</button>
                  <button className="remove" onClick={() => updateCart(item.id, 0)}>Eliminar</button>
                </div>
              </div>
              <strong>{money(item.total)}</strong>
            </article>
          ))}
        </div>
        {cartItems.length > 0 && (
          <div className="cart-summary">
            <p><span>Subtotal</span><strong>{money(subtotal)}</strong></p>
            <p><span>Descuento</span><strong>−{money(discount)}</strong></p>
            <p className="total"><span>Total</span><strong>{money(total)}</strong></p>
            <button className="pdf-button" onClick={downloadPDF}>Descargar PDF del pedido</button>
            {orderError && <p className="order-error" role="alert">{orderError}</p>}
            <button className="checkout" onClick={buyByWhatsApp}>Comprar por WhatsApp</button>
          </div>
        )}
      </aside>}
      {adminOpen && (
        <AdminDashboard
          onClose={closeAdmin}
          onCatalogUpdate={setProducts}
          onDiscountUpdate={setDiscountRules}
        />
      )}
    </div>
  )
}

export default App
