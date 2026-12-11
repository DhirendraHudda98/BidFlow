/**
 * Lazy-loads jsPDF only when the user requests a receipt download.
 */
export async function downloadAuctionReceiptPdf({ auction, buyerName = 'Winning Bidder' }) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });

  const margin = 48;
  let y = 56;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('BidFlow Auction Receipt', margin, y);

  y += 22;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Generated ${new Date().toLocaleString()}`, margin, y);

  y += 28;
  doc.setDrawColor(220);
  doc.line(margin, y, 547, y);

  y += 28;
  doc.setTextColor(20);
  doc.setFontSize(12);

  const rows = [
    ['Lot ID', auction._id || '—'],
    ['Item', auction.title || '—'],
    ['Category', auction.category || '—'],
    ['Winning Buyer', buyerName],
    ['Seller', auction.sellerId?.name || 'Verified Seller'],
    ['Final Winning Bid', `$${Number(auction.currentPrice || 0).toLocaleString()}`],
    ['Auction Ended', auction.endsAt ? new Date(auction.endsAt).toLocaleString() : '—'],
    ['Status', 'WON · RESERVE MET'],
  ];

  for (const [label, val] of rows) {
    doc.setFont('helvetica', 'bold');
    doc.text(`${label}:`, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(val), margin + 150, y, { maxWidth: 340 });
    y += 24;
  }

  y += 18;
  doc.setDrawColor(220);
  doc.line(margin, y, 547, y);
  y += 24;
  doc.setFontSize(10);
  doc.setTextColor(110);
  doc.text('Thank you for bidding with BidFlow — real-time verified auctions.', margin, y);

  const safeSlug = String(auction.title || 'lot')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 32);
  doc.save(`bidflow-receipt-${safeSlug}.pdf`);
}
