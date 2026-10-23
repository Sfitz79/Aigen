(() => {
  const productSection = document.querySelector('[data-product-section]');
  if (!productSection) return;

  const variantSelect = productSection.querySelector('[data-variant-select]');
  const priceContainer = productSection.querySelector('[data-product-price]');
  const submitButton = productSection.querySelector('[data-submit-button]');
  if (!variantSelect || !priceContainer || !submitButton) return;

  const currency = priceContainer.dataset.currency;
  const formatPrice = (cents) => new Intl.NumberFormat(document.documentElement.lang || 'en-GB', {
    style: 'currency',
    currency,
  }).format(Number(cents) / 100);

  variantSelect.addEventListener('change', () => {
    const option = variantSelect.selectedOptions[0];
    if (!option) return;

    const price = Number(option.dataset.price);
    const compare = Number(option.dataset.compare);
    const oldPrice = priceContainer.querySelector('del');
    if (compare > price) {
      const compareElement = oldPrice || document.createElement('del');
      compareElement.textContent = formatPrice(compare);
      if (!oldPrice) priceContainer.prepend(compareElement);
    } else if (oldPrice) {
      oldPrice.remove();
    }

    const currentPrice = priceContainer.querySelector('span') || document.createElement('span');
    currentPrice.textContent = formatPrice(price);
    if (!currentPrice.parentElement) priceContainer.append(currentPrice);

    const available = !option.disabled;
    submitButton.disabled = !available;
    submitButton.textContent = available ? 'Add to bag' : 'Currently unavailable';
  });
})();
