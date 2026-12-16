import { useEffect, useMemo, useRef, useState } from 'react'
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
  const [searchOpen, setSearchOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [selectedImageIndex, setSelectedImageIndex] = useState(0)
  const [catalogScroll, setCatalogScroll] = useState({ canPrevious: false, canNext: false })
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
  const catalogRailRef = useRef(null)
  const searchInputRef = useRef(null)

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
  const selectedImages = selectedProduct
    ? (Array.isArray(selectedProduct.images) && selectedProduct.images.length
      ? selectedProduct.images
      : [selectedProduct.image]).filter(Boolean)
    : []

  useEffect(() => {
    const rail = catalogRailRef.current
    if (!rail) {
      setCatalogScroll({ canPrevious: false, canNext: false })
      return undefined
    }

    const updateScrollState = () => {
      const canPrevious = rail.scrollLeft > 1
      const canNext = rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 1
      setCatalogScroll((current) => (
        current.canPrevious === canPrevious && current.canNext === canNext
          ? current
          : { canPrevious, canNext }
      ))
    }

    rail.scrollTo({ left: 0, behavior: 'smooth' })
    updateScrollState()
    rail.addEventListener('scroll', updateScrollState, { passive: true })
    window.addEventListener('resize', updateScrollState)
    return () => {
      rail.removeEventListener('scroll', updateScrollState)
      window.removeEventListener('resize', updateScrollState)
    }
  }, [category, filteredProducts.length, products, search, selectedProduct])

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
  }, [searchOpen])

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

  const showProduct = (product) => {
    setSelectedProduct(product)
    setSelectedImageIndex(0)
    setMenuOpen(false)
    setSearchOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const returnToCatalog = () => {
    setSelectedProduct(null)
    setSelectedImageIndex(0)
    setSearchOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const selectCategory = (nextCategory) => {
    setCategory(nextCategory)
    setSelectedProduct(null)
    setMenuOpen(false)
    setSearchOpen(false)
    document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const moveCatalog = (direction) => {
    const rail = catalogRailRef.current
    if (!rail) return
    rail.scrollBy({ left: direction * Math.max(rail.clientWidth * 0.78, 280), behavior: 'smooth' })
  }

  const addToCart = (product) => {
    const quantity = quantities[product.id] || 1
    setCart((current) => ({ ...current, [product.id]: (current[product.id] || 0) + quantity }))
    setCartOpen(true)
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
        <a className="brand" href="#catalogo" onClick={selectedProduct ? (event) => { event.preventDefault(); returnToCatalog() } : undefined} aria-label="NEXORA TECH, volver al catálogo">
          <span className="brand-mark">N</span>
          <span><strong>NEXORA</strong><small>TECH</small></span>
        </a>
        <button className="menu-button icon-button" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'} aria-expanded={menuOpen} aria-controls="main-navigation">
          <span className="menu-glyph" aria-hidden="true">{menuOpen ? '×' : '☰'}</span>
        </button>
        <nav className={menuOpen ? 'nav open' : 'nav'} id="main-navigation" aria-label="Colecciones">
          {categories.map((item) => (
            <button className={category === item ? 'nav-category active' : 'nav-category'} key={item} onClick={() => selectCategory(item)}>{item}</button>
          ))}
          <a href="#promociones" onClick={() => { setSelectedProduct(null); setMenuOpen(false) }}>Promociones</a>
        </nav>
        <div className="header-actions">
          <button className="icon-button" onClick={() => setSearchOpen(!searchOpen)} aria-label={searchOpen ? 'Cerrar búsqueda' : 'Buscar productos'} aria-expanded={searchOpen}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.3 4.3" /></svg>
          </button>
          <a className="icon-button" href="#admin" aria-label="Acceso de administrador" title="Acceso de administrador">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.3" /><path d="M5.5 20a6.5 6.5 0 0 1 13 0" /></svg>
          </a>
          <button className="icon-button cart-button" onClick={() => setCartOpen(true)} aria-label={`Abrir carrito, ${cartCount} productos`}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 4.5h2l2.1 11.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 1.9-1.5l1.5-7.3H6.1" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg>
            <span className="cart-count">{cartCount}</span>
          </button>
        </div>
      </header>

      {searchOpen && (
        <div className="search-panel">
          <label className="header-search">
            <span className="visually-hidden">Buscar productos</span>
            <input ref={searchInputRef} value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setSearchOpen(false) }} placeholder="Buscar productos" />
          </label>
          {search && <button className="search-clear" onClick={() => setSearch('')}>Limpiar</button>}
        </div>
      )}

      <main className={selectedProduct ? 'store-main product-view-active' : 'store-main'}>
        {selectedProduct ? (
          <section className="product-detail-view" key={selectedProduct.id}>
            <div className="detail-back-row">
              <button onClick={returnToCatalog}><span aria-hidden="true">←</span> Volver a la colección</button>
              <span>{selectedProduct.category}</span>
            </div>
            <div className="detail-layout">
              <div className="detail-gallery">
                <div className="detail-image-stage">
                  {selectedProduct.featured && <span className="detail-label">SELECCIÓN NEXORA</span>}
                  <img key={selectedImages[selectedImageIndex]} src={getAssetUrl(selectedImages[selectedImageIndex])} alt={selectedProduct.name} />
                </div>
                {selectedImages.length > 1 && (
                  <div className="detail-thumbnails" aria-label="Imágenes del producto">
                    {selectedImages.map((image, index) => (
                      <button className={selectedImageIndex === index ? 'active' : ''} key={image} onClick={() => setSelectedImageIndex(index)} aria-label={`Ver imagen ${index + 1}`}>
                        <img src={getAssetUrl(image)} alt="" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="detail-copy">
                <span className="detail-kicker">NEXORA TECH <i>/</i> {selectedProduct.category}</span>
                <h1>{selectedProduct.name}</h1>
                <div className="detail-price"><strong>{money(selectedProduct.price)}</strong><span>USD</span></div>
                <p className="detail-summary">{selectedProduct.summary || selectedProduct.description}</p>
                {selectedProduct.description && <p className="detail-description">{selectedProduct.description}</p>}
                {selectedProduct.gift && (
                  <p className="detail-gift"><span aria-hidden="true">✳</span>{selectedProduct.gift.label}</p>
                )}
                <div className="detail-rule" />
                <div className="detail-availability">
                  <span>Disponibilidad y compatibilidad</span>
                  <a href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(`Hola, NEXORA TECH. Quiero confirmar disponibilidad y compatibilidad de ${selectedProduct.name}.`)}`} target="_blank" rel="noreferrer">Consultar por WhatsApp <span aria-hidden="true">↗</span></a>
                </div>
                <div className="detail-purchase">
                  <div className="detail-quantity">
                    <span>Cantidad</span>
                    <div className="stepper">
                      <button onClick={() => setQuantity(selectedProduct.id, (quantities[selectedProduct.id] || 1) - 1)} disabled={(quantities[selectedProduct.id] || 1) <= 1} aria-label="Disminuir cantidad">−</button>
                      <span>{quantities[selectedProduct.id] || 1}</span>
                      <button onClick={() => setQuantity(selectedProduct.id, (quantities[selectedProduct.id] || 1) + 1)} aria-label="Aumentar cantidad">+</button>
                    </div>
                  </div>
                  <button className="detail-add" onClick={() => addToCart(selectedProduct)}>
                    Agregar al carrito <span aria-hidden="true">→</span>
                  </button>
                  {getDiscount(quantities[selectedProduct.id] || 1) > 0 && (
                    <p className="detail-saving">Descuento por cantidad: {getDiscount(quantities[selectedProduct.id] || 1)}%</p>
                  )}
                  <p className="detail-delivery">Entrega coordinada para viernes o sábado, sujeta a confirmación.</p>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <>
            <section className="catalog" id="catalogo" aria-labelledby="catalog-title">
              <div className="catalog-heading">
                <div className="catalog-intro">
                  <span className="eyebrow">NEXORA TECH <i>/</i> COLECCIÓN</span>
                  <h1 id="catalog-title">{category === 'Todos' ? 'Tecnología, elegida para tu día.' : category}</h1>
                  <p>Explora accesorios seleccionados con cuidado, diseñados para acompañarte donde vayas.</p>
                </div>
                <div className="catalog-navigation">
                  <span>{String(filteredProducts.length).padStart(2, '0')} productos</span>
                  <div className="rail-controls">
                    <button onClick={() => moveCatalog(-1)} aria-label="Ver productos anteriores" disabled={!catalogScroll.canPrevious}><span aria-hidden="true">←</span></button>
                    <button onClick={() => moveCatalog(1)} aria-label="Ver productos siguientes" disabled={!catalogScroll.canNext}><span aria-hidden="true">→</span></button>
                  </div>
                </div>
              </div>
              {catalogError && <p className="catalog-error" role="status">{catalogError}</p>}
              <div className="category-row" role="tablist" aria-label="Filtrar por colección">
                {categories.map((item) => (
                  <button className={category === item ? 'active' : ''} key={item} onClick={() => selectCategory(item)} role="tab" aria-selected={category === item}>{item}</button>
                ))}
              </div>
              {filteredProducts.length ? (
                <div className="product-rail" ref={catalogRailRef} key={`${category}-${search}`}>
                  {filteredProducts.map((product, index) => (
                    <article className="product-card" key={product.id} style={{ animationDelay: `${Math.min(index, 8) * 55}ms` }}>
                      <button className="product-image-button" onClick={() => showProduct(product)} aria-label={`Ver detalles de ${product.name}`}>
                        <div className="product-image-stage">
                          {product.featured && <span className="product-label">SELECCIÓN NEXORA</span>}
                          <img src={getAssetUrl(product.image)} alt={product.name} loading={index > 2 ? 'lazy' : 'eager'} />
                          <span className="product-image-action" aria-hidden="true">↗</span>
                        </div>
                      </button>
                      <div className="product-card-copy">
                        <span className="product-category">{product.category}</span>
                        <button className="product-name" onClick={() => showProduct(product)}>{product.name}</button>
                        <div className="product-card-bottom">
                          <strong>{money(product.price)} <small>USD</small></strong>
                          <button className="discover-link" onClick={() => showProduct(product)}>Descubrir <span aria-hidden="true">→</span></button>
                        </div>
                        {product.gift && <p className="product-promotion">{product.gift.label}</p>}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="empty-collection">No encontramos productos con esa búsqueda. Prueba otro término.</p>
              )}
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
          </>
        )}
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
