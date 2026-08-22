/**
 * فاکتوریار — منوی موبایل جمع‌شونده
 * v1.6.1: مدیریت منوی کناری در صفحه‌های کوچک
 */
export function initMobileMenu() {
  const sidebar = document.querySelector('.sidebar');
  if (!sidebar) return;
  
  // ایجاد دکمه‌ی toggle
  const toggle = document.createElement('button');
  toggle.className = 'menu-toggle';
  toggle.setAttribute('aria-label', 'باز/بسته کردن منو');
  toggle.innerHTML = '☰';
  toggle.addEventListener('click', () => toggleSidebar(sidebar));
  
  // ایجاد backdrop
  const backdrop = document.createElement('div');
  backdrop.className = 'sidebar-backdrop';
  backdrop.addEventListener('click', () => closeSidebar(sidebar));
  
  const header = document.querySelector('.topbar, header');
  if (header) header.prepend(toggle);
  document.body.appendChild(backdrop);
  
  // بستن منو با Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sidebar.classList.contains('open')) {
      closeSidebar(sidebar);
    }
  });
}

function toggleSidebar(sidebar) {
  sidebar.classList.toggle('open');
  document.querySelector('.sidebar-backdrop')?.classList.toggle('show', sidebar.classList.contains('open'));
}

function closeSidebar(sidebar) {
  sidebar.classList.remove('open');
  document.querySelector('.sidebar-backdrop')?.classList.remove('show');
}
