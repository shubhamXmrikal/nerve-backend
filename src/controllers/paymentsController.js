// ── GET /api/payments/:vcNo ───────────────────────────────────────────────────
// TODO: map to real payment table once confirmed
async function getPaymentHistory(req, res) {
  const { vcNo } = req.params

  // Mock data — replace with real query when payment table mapping is confirmed
  const mockPayments = [
    { date: '2025-05-01', amount: 349, mode: 'UPI',        status: 'Success', txnId: 'TXN100001' },
    { date: '2025-04-01', amount: 349, mode: 'Debit Card', status: 'Success', txnId: 'TXN099821' },
    { date: '2025-03-01', amount: 349, mode: 'UPI',        status: 'Success', txnId: 'TXN098743' },
    { date: '2025-02-01', amount: 199, mode: 'Net Banking', status: 'Success', txnId: 'TXN097612' },
    { date: '2025-01-01', amount: 349, mode: 'UPI',        status: 'Failed',  txnId: 'TXN096501' },
  ]

  return res.json({
    success: true,
    vcNo,
    payments: mockPayments,
    note: 'Mock data — payment table mapping pending',
  })
}

module.exports = { getPaymentHistory }
