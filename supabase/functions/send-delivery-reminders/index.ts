import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const escapeHtml = (value: string) => {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }
  return value.replace(/[&<>"']/g, (character) => entities[character])
}

Deno.serve(async (request) => {
  const expectedSecret = Deno.env.get('CRON_SECRET')
  if (!expectedSecret || request.headers.get('x-cron-secret') !== expectedSecret) {
    return new Response('Unauthorized', { status: 401 })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  const sender = Deno.env.get('RESEND_FROM_EMAIL')
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !sender) {
    return Response.json({ error: 'Reminder service secrets are not fully configured.' }, { status: 500 })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey)
  const { data: dueOrders, error: queryError } = await supabase
    .from('orders')
    .select('id,email,customer_name,items,delivery_date')
    .eq('email_reminder_consent', true)
    .not('delivery_date', 'is', null)
    .lte('reminder_at', new Date().toISOString())
    .is('reminder_sent_at', null)
    .is('reminder_claimed_at', null)
    .limit(50)

  if (queryError) {
    console.error('Could not query due reminders:', queryError.message)
    return Response.json({ error: 'Could not query due reminders.' }, { status: 500 })
  }

  let sent = 0
  const failedOrderIds: string[] = []
  for (const order of dueOrders ?? []) {
    const { data: claimed, error: claimError } = await supabase
      .from('orders')
      .update({ reminder_claimed_at: new Date().toISOString() })
      .eq('id', order.id)
      .is('reminder_claimed_at', null)
      .is('reminder_sent_at', null)
      .select('id')
      .maybeSingle()

    if (claimError) {
      console.error(`Could not claim reminder ${order.id}:`, claimError.message)
      failedOrderIds.push(order.id)
      continue
    }
    if (!claimed) continue

    const deliveryDate = new Intl.DateTimeFormat('es-EC', {
      dateStyle: 'full',
      timeZone: 'America/Guayaquil',
    }).format(new Date(`${order.delivery_date}T12:00:00-05:00`))
    const items = Array.isArray(order.items)
      ? order.items.map((item: { name?: string; quantity?: number }) =>
        `${escapeHtml(String(item.name ?? 'Producto'))} x ${Number(item.quantity ?? 1)}`).join('<br>')
      : 'Pedido en NEXORA TECH'
    const customerName = escapeHtml(String(order.customer_name || 'cliente'))

    try {
      const emailResponse = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: sender,
          to: [order.email],
          subject: 'Recordatorio de entrega | NEXORA TECH',
          html: `<p>Hola ${customerName},</p><p>Te recordamos que tu entrega de NEXORA TECH está programada para <strong>${escapeHtml(deliveryDate)}</strong>.</p><p>${items}</p><p>Si necesitas coordinar un cambio, responde a este correo o escríbenos por WhatsApp al +593 986 289 620.</p><p>Este recordatorio se envía porque lo solicitaste al realizar tu pedido.</p>`,
        }),
      })
      if (!emailResponse.ok) {
        throw new Error(`Resend returned ${emailResponse.status}: ${await emailResponse.text()}`)
      }

      const { error: updateError } = await supabase
        .from('orders')
        .update({ reminder_sent_at: new Date().toISOString(), reminder_claimed_at: null })
        .eq('id', order.id)
      if (updateError) throw new Error(`Could not mark reminder sent: ${updateError.message}`)
      sent += 1
    } catch (error) {
      await supabase.from('orders')
        .update({ reminder_claimed_at: null })
        .eq('id', order.id)
      console.error(`Reminder delivery failed for order ${order.id}:`, error)
      failedOrderIds.push(order.id)
    }
  }

  return Response.json({ sent, failed: failedOrderIds.length, failedOrderIds })
})
