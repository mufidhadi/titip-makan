import pytest
from playwright.async_api import async_playwright, expect


@pytest.mark.asyncio
async def test_multi_menu_order_in_one_submission(live_server):
    BASE_URL = live_server
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
        )
        page = await context.new_page()

        # Coordinator creates a fresh session (use UI so no direct DB setup needed)
        await page.goto(f"{BASE_URL}/coordinator")
        await page.wait_for_load_state("networkidle")
        create_card = page.locator("#create-session-card")
        if not await create_card.is_visible():
            await page.click("#btn-new-session-toggle")
            await page.wait_for_timeout(200)
        await page.fill("#cs-title", "Sesi Multi Menu E2E")
        await page.fill("#cs-coordinator", "Irzi")
        await page.fill("#cs-phone", "6281234567890")
        await page.fill("#cs-vendors", "Babun")
        await page.fill("#cs-cutoff", "45")
        await page.fill("#cs-payment", "gopay")
        await page.click('#create-session-form button[type="submit"]')
        await expect(page.locator("#coord-session-title")).to_have_text("Sesi Multi Menu E2E", timeout=5000)

        # Member page
        await page.goto(f"{BASE_URL}/")
        await page.wait_for_load_state("networkidle")
        await page.locator("#btn-mobile-open-order-modal").dispatch_event("click")
        await page.wait_for_timeout(300)
        assert await page.is_visible("#modal-order")
        assert await page.is_visible("#btn-add-another-menu")

        await page.fill("#input-username", "Rapat")

        # Item 1 -> queue
        await page.fill("#input-tenant", "Babun")
        await page.fill("#input-menu", "Nasi Ayam Bakar")
        await page.fill("#input-notes", "pedas")
        await page.fill("#input-price", "22000")
        await page.click("#btn-add-another-menu")

        await expect(page.locator("#order-draft-section")).to_be_visible()
        await expect(page.locator("#draft-count")).to_have_text("1")
        draft_text = await page.inner_text("#order-draft-list")
        assert "Nasi Ayam Bakar" in draft_text
        assert "Babun" in draft_text
        assert "pedas" in draft_text
        # Item fields cleared but tenant kept for quick same-warung next item, username kept
        assert await page.input_value("#input-tenant") == "Babun"
        assert await page.input_value("#input-menu") == ""
        assert await page.input_value("#input-notes") == ""
        assert await page.input_value("#input-price") == ""
        assert await page.input_value("#input-username") == "Rapat"
        # Toast is purely informational and must not intercept taps on the modal buttons
        toast_pointer_events = await page.evaluate(
            "() => getComputedStyle(document.querySelector('#toast-container > div')).pointerEvents"
        )
        assert toast_pointer_events == "none"

        # Item 2 -> queue
        await page.fill("#input-tenant", "Babun")
        await page.fill("#input-menu", "Es Teh Manis")
        await page.fill("#input-price", "5000")
        await page.click("#btn-add-another-menu")
        await expect(page.locator("#draft-count")).to_have_text("2")
        await expect(page.locator("#btn-submit-order-label")).to_contain_text("Simpan 2 Menu")
        await expect(page.locator("#btn-submit-order-label")).to_contain_text("Rp 27.000")

        # Third item queued then removed -> back to 2 items
        await page.fill("#input-tenant", "Babun")
        await page.fill("#input-menu", "Air Mineral")
        await page.fill("#input-price", "5000")
        await page.click("#btn-add-another-menu")
        await expect(page.locator("#draft-count")).to_have_text("3")
        await page.locator("#order-draft-list li").last.locator("button").click()
        await expect(page.locator("#draft-count")).to_have_text("2")
        await expect(page.locator("#btn-submit-order-label")).to_contain_text("Simpan 2 Menu")

        # Submit all queued items in one go
        await page.click("#btn-submit-order")
        await expect(page.locator("#modal-step-success")).to_be_visible(timeout=5000)
        preview_text = await page.inner_text("#order-success-preview")
        assert "Menu (2):" in preview_text
        assert "Nasi Ayam Bakar" in preview_text
        assert "Es Teh Manis" in preview_text
        assert "Rp 27.000" in preview_text

        wa_href = await page.locator("#btn-wa-notify-coordinator").get_attribute("href")
        assert "Nasi%20Ayam%20Bakar" in wa_href
        assert "Es%20Teh%20Manis" in wa_href
        assert "Total" in wa_href

        await page.locator("#btn-finish-and-view-table").dispatch_event("click")
        await page.wait_for_timeout(400)
        cards_text = await page.inner_text("#orders-cards-container")
        assert "Rapat" in cards_text
        assert "Nasi Ayam Bakar" in cards_text
        assert "Es Teh Manis" in cards_text
        summary_text = await page.inner_text("#summary-amount-text")
        assert "27.000" in summary_text

        await browser.close()


@pytest.mark.asyncio
async def test_queued_item_plus_current_line_submit_together(live_server):
    """A filled current line is included with queued items when the user submits directly."""
    BASE_URL = live_server
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        page = await context.new_page()

        await page.goto(f"{BASE_URL}/coordinator")
        await page.wait_for_load_state("networkidle")
        if not await page.locator("#create-session-card").is_visible():
            await page.click("#btn-new-session-toggle")
            await page.wait_for_timeout(200)
        await page.fill("#cs-title", "Sesi Multi Menu Gabungan")
        await page.fill("#cs-coordinator", "Irzi")
        await page.fill("#cs-vendors", "Mie Ayam, Babun")
        await page.fill("#cs-cutoff", "45")
        await page.click('#create-session-form button[type="submit"]')
        await expect(page.locator("#coord-session-title")).to_have_text("Sesi Multi Menu Gabungan", timeout=5000)

        await page.goto(f"{BASE_URL}/")
        await page.wait_for_load_state("networkidle")
        await page.locator("#btn-mobile-open-order-modal").dispatch_event("click")
        await page.wait_for_timeout(300)

        await page.fill("#input-username", "Gabungan")
        await page.fill("#input-tenant", "Mie Ayam")
        await page.fill("#input-menu", "Mie Ayam Bakso")
        await page.fill("#input-price", "18000")
        await page.click("#btn-add-another-menu")
        await expect(page.locator("#draft-count")).to_have_text("1")

        # Fill second line but submit without clicking "Tambah Menu Lain"
        await page.fill("#input-tenant", "Babun")
        await page.fill("#input-menu", "Es Teh Manis")
        await page.fill("#input-price", "5000")
        await expect(page.locator("#btn-submit-order-label")).to_contain_text("Simpan 2 Menu")
        await expect(page.locator("#btn-submit-order-label")).to_contain_text("Rp 23.000")

        await page.click("#btn-submit-order")
        await expect(page.locator("#modal-step-success")).to_be_visible(timeout=5000)
        preview = await page.inner_text("#order-success-preview")
        assert "Menu (2):" in preview
        assert "Mie Ayam Bakso" in preview
        assert "Es Teh Manis" in preview
        assert "Rp 23.000" in preview

        await page.locator("#btn-finish-and-view-table").dispatch_event("click")
        await page.wait_for_timeout(400)
        cards_text = await page.inner_text("#orders-cards-container")
        assert "Gabungan" in cards_text
        assert "Mie Ayam Bakso" in cards_text
        assert "Es Teh Manis" in cards_text
        await browser.close()
