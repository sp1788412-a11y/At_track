(function (global) {
  let bootAnimated = false;
  let interactiveBound = false;
  let activeModalCloseTl = null;

  function canAnimate() {
    if (!global.gsap) return false;
    if (global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
    return true;
  }

  function animateAppBoot() {
    if (bootAnimated || !canAnimate()) return;
    bootAnimated = true;

    const gsap = global.gsap;
    const tl = gsap.timeline({ defaults: { ease: 'power2.out', clearProps: 'transform,opacity' } });

    const brand = document.querySelector('.sidebar .brand');
    const navItems = document.querySelectorAll('.sidebar-nav .nav-item');
    const topbar = document.querySelector('.topbar');
    const launcher = document.getElementById('cbLauncher');

    if (brand) {
      tl.from(brand, { y: -10, opacity: 0, duration: 0.3 });
    }
    if (navItems.length) {
      tl.from(navItems, { x: -12, opacity: 0, duration: 0.28, stagger: 0.04 }, '-=0.18');
    }
    if (topbar) {
      tl.from(topbar, { y: -8, opacity: 0, duration: 0.28 }, 0.05);
    }
    if (launcher && !launcher.classList.contains('hidden')) {
      tl.from(launcher, { scale: 0.8, y: 14, opacity: 0, duration: 0.32, ease: 'back.out(1.6)' }, '-=0.15');
    }
  }

  function animateClassBanner(bannerEl) {
    if (!bannerEl || !canAnimate()) return;
    const gsap = global.gsap;
    const targets = bannerEl.querySelectorAll('.class-banner-left, .class-banner-actions');
    if (!targets.length) return;

    gsap.killTweensOf(targets);
    gsap.from(targets, {
      y: 8,
      opacity: 0,
      duration: 0.28,
      stagger: 0.05,
      ease: 'power2.out',
      clearProps: 'transform,opacity'
    });
  }

  function animateCharts(rootEl) {
    if (!rootEl || !canAnimate()) return;
    const gsap = global.gsap;

    const bars = rootEl.querySelectorAll('.chart-svg-wide g rect');
    if (bars.length) {
      gsap.killTweensOf(bars);
      gsap.from(bars, {
        scaleY: 0,
        transformOrigin: '50% 100%',
        duration: 0.45,
        stagger: 0.03,
        ease: 'power3.out',
        clearProps: 'transform'
      });
    }

    const ringArcs = rootEl.querySelectorAll('.chart-donut-wrap svg circle:not(:first-child), .mini-ring-box svg circle:not(:first-child)');
    if (ringArcs.length) {
      gsap.killTweensOf(ringArcs);
      gsap.from(ringArcs, {
        opacity: 0,
        scale: 0.9,
        transformOrigin: '50% 50%',
        duration: 0.4,
        stagger: 0.05,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
    }

    const progressFills = rootEl.querySelectorAll('.progress-fill');
    if (progressFills.length) {
      gsap.killTweensOf(progressFills);
      gsap.from(progressFills, {
        scaleX: 0,
        transformOrigin: '0% 50%',
        duration: 0.45,
        stagger: 0.04,
        ease: 'power2.out',
        clearProps: 'transform'
      });
    }
  }

  function animateViewTransition(containerEl) {
    if (!containerEl || !canAnimate()) return;
    const gsap = global.gsap;

    const statCards = containerEl.querySelectorAll('.stat-card');
    const blocks = containerEl.querySelectorAll('.toolbar, .card, .empty-state');

    gsap.killTweensOf(statCards);
    gsap.killTweensOf(blocks);

    if (statCards.length) {
      gsap.from(statCards, {
        y: 14,
        opacity: 0,
        scale: 0.98,
        duration: 0.34,
        stagger: 0.045,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
    }

    if (blocks.length) {
      gsap.from(blocks, {
        y: 12,
        opacity: 0,
        duration: 0.32,
        stagger: 0.045,
        delay: statCards.length ? 0.06 : 0,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
    }

    animateCharts(containerEl);
  }

  function animateModalOpen(backdropEl, cardEl) {
    if (!backdropEl) return;
    if (activeModalCloseTl) {
      activeModalCloseTl.kill();
      activeModalCloseTl = null;
    }
    backdropEl.classList.remove('hidden');

    if (!canAnimate()) return;
    const gsap = global.gsap;
    gsap.killTweensOf(backdropEl);
    if (cardEl) gsap.killTweensOf(cardEl);

    gsap.fromTo(
      backdropEl,
      { opacity: 0 },
      { opacity: 1, duration: 0.2, ease: 'power2.out', clearProps: 'opacity' }
    );

    if (cardEl) {
      gsap.fromTo(
        cardEl,
        { y: 18, scale: 0.96, opacity: 0 },
        {
          y: 0,
          scale: 1,
          opacity: 1,
          duration: 0.28,
          ease: 'back.out(1.4)',
          clearProps: 'transform,opacity'
        }
      );
      animateCharts(cardEl);
    }
  }

  function animateModalClose(backdropEl, cardEl, onDone) {
    const finish = () => {
      if (backdropEl) {
        backdropEl.classList.add('hidden');
        if (global.gsap) global.gsap.set(backdropEl, { clearProps: 'opacity' });
      }
      if (cardEl && global.gsap) {
        global.gsap.set(cardEl, { clearProps: 'transform,opacity' });
      }
      if (onDone) onDone();
    };

    if (!backdropEl || backdropEl.classList.contains('hidden') || !canAnimate()) {
      finish();
      return;
    }

    const gsap = global.gsap;
    gsap.killTweensOf(backdropEl);
    if (cardEl) gsap.killTweensOf(cardEl);

    const tl = gsap.timeline({
      onComplete: () => {
        activeModalCloseTl = null;
        finish();
      }
    });
    activeModalCloseTl = tl;
    if (cardEl) {
      tl.to(cardEl, { y: 10, scale: 0.97, opacity: 0, duration: 0.16, ease: 'power2.in' }, 0);
    }
    tl.to(backdropEl, { opacity: 0, duration: 0.16, ease: 'power2.in' }, 0);
  }

  function animateToastIn(toastEl) {
    if (!toastEl || !canAnimate()) return;
    global.gsap.fromTo(
      toastEl,
      { x: 28, opacity: 0, scale: 0.96 },
      { x: 0, opacity: 1, scale: 1, duration: 0.28, ease: 'back.out(1.4)', clearProps: 'transform,opacity' }
    );
  }

  function animateToastOut(toastEl, onDone) {
    if (!toastEl) return;
    if (!canAnimate() || !toastEl.isConnected) {
      if (onDone) onDone();
      return;
    }
    global.gsap.to(toastEl, {
      x: 24,
      opacity: 0,
      duration: 0.2,
      ease: 'power2.in',
      onComplete: () => {
        if (onDone) onDone();
      }
    });
  }

  function animateChatbotOpen(drawerEl, launcherEl) {
    if (launcherEl) launcherEl.classList.add('hidden');
    if (!drawerEl) return;
    drawerEl.classList.remove('hidden');

    if (!canAnimate()) return;
    const gsap = global.gsap;
    gsap.killTweensOf(drawerEl);
    gsap.fromTo(
      drawerEl,
      { y: 20, scale: 0.93, opacity: 0, transformOrigin: '100% 100%' },
      {
        y: 0,
        scale: 1,
        opacity: 1,
        duration: 0.3,
        ease: 'back.out(1.3)',
        clearProps: 'transform,opacity'
      }
    );

    const chips = drawerEl.querySelectorAll('.cb-chip');
    if (chips.length) {
      gsap.killTweensOf(chips);
      gsap.from(chips, {
        y: 6,
        opacity: 0,
        duration: 0.22,
        stagger: 0.03,
        delay: 0.08,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
    }
  }

  function animateChatbotClose(drawerEl, launcherEl) {
    const showLauncher = () => {
      if (!launcherEl) return;
      launcherEl.classList.remove('hidden');
      if (canAnimate()) {
        global.gsap.fromTo(
          launcherEl,
          { scale: 0.85, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.22, ease: 'back.out(1.6)', clearProps: 'transform,opacity' }
        );
      }
    };

    if (!drawerEl || drawerEl.classList.contains('hidden') || !canAnimate()) {
      if (drawerEl) drawerEl.classList.add('hidden');
      showLauncher();
      return;
    }

    const gsap = global.gsap;
    gsap.killTweensOf(drawerEl);
    gsap.to(drawerEl, {
      y: 16,
      scale: 0.94,
      opacity: 0,
      transformOrigin: '100% 100%',
      duration: 0.18,
      ease: 'power2.in',
      onComplete: () => {
        drawerEl.classList.add('hidden');
        gsap.set(drawerEl, { clearProps: 'transform,opacity' });
        showLauncher();
      }
    });
  }

  function animateLatestChatMessage(messagesBoxEl) {
    if (!messagesBoxEl || !canAnimate()) return;
    const latest = messagesBoxEl.querySelector('.cb-msg:last-child');
    if (!latest) return;

    global.gsap.from(latest, {
      y: 10,
      opacity: 0,
      scale: 0.97,
      duration: 0.24,
      ease: 'power2.out',
      clearProps: 'transform,opacity'
    });
  }

  function bindInteractiveFeedback() {
    if (interactiveBound) return;
    interactiveBound = true;

    document.addEventListener('pointerdown', e => {
      if (!canAnimate()) return;
      const target = e.target.closest('.btn, .nav-item, .class-pill, .att-pill, .sidebar-class-btn, .cb-chip');
      if (!target || target.disabled) return;

      global.gsap.fromTo(
        target,
        { scale: 0.96 },
        { scale: 1, duration: 0.22, ease: 'back.out(2)', clearProps: 'transform', overwrite: 'auto' }
      );
    }, { passive: true });
  }

  global.AtTrackMotion = {
    animateAppBoot,
    animateClassBanner,
    animateViewTransition,
    animateCharts,
    animateModalOpen,
    animateModalClose,
    animateToastIn,
    animateToastOut,
    animateChatbotOpen,
    animateChatbotClose,
    animateLatestChatMessage,
    bindInteractiveFeedback
  };
})(window);
