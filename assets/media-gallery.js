if (!customElements.get('media-gallery')) {
  customElements.define(
    'media-gallery',
    class MediaGallery extends HTMLElement {
      constructor() {
        super();
        this.elements = {
          liveRegion: this.querySelector('[id^="GalleryStatus"]'),
          viewer: this.querySelector('[id^="GalleryViewer"]'),
          thumbnails: this.querySelector('[id^="GalleryThumbnails"]'),
        };
        this.mql = window.matchMedia('(min-width: 750px)');
        this.zoomBehavior = this.dataset.zoomBehavior || 'inside';
        this._zoomInsideBusy = false;
        this._zoomInsideTargetScale = 2.5;
        this._zoomPointerStart = null;
        this._zoomInsideReady = false;

        this._initImageZoom();
        const mainSlideshow = this.querySelector('.product-media-gallery__main');
        if (mainSlideshow) {
          mainSlideshow.addEventListener('swiper:slideChange', () => {
            this._closeAnyZoomInside();
          });
        }
        if (!this.elements.thumbnails) return;

        this.elements.viewer.addEventListener(
          'slideChanged',
          debounce(this.onSlideChanged.bind(this), 500)
        );
        this.elements.thumbnails
          .querySelectorAll('[data-target]')
          .forEach(mediaToSwitch => {
            mediaToSwitch
              .querySelector('button')
              .addEventListener(
                'click',
                this.setActiveMedia.bind(
                  this,
                  mediaToSwitch.dataset.target,
                  false
                )
              );
          });
        if (
          this.dataset.desktopLayout.includes('thumbnail') &&
          this.mql.matches
        )
          this.removeListSemantic();
      }

      disconnectedCallback() {
        if (this._zoomTapCloseBound) {
          document.removeEventListener(
            'pointerdown',
            this._zoomTapCloseBound,
            true
          );
          document.removeEventListener(
            'pointerup',
            this._zoomTapCloseBound,
            true
          );
        }
        this._closeAnyZoomInside();
      }

      onSlideChanged(event) {
        const thumbnail = this.elements.thumbnails.querySelector(
          `[data-target="${event.detail.currentElement.dataset.mediaId}"]`
        );
        this.setActiveThumbnail(thumbnail);
      }

      setActiveMedia(mediaId, prepend) {
        const activeMedia =
          this.elements.viewer.querySelector(`[data-media-id="${mediaId}"]`) ||
          this.elements.viewer.querySelector('[data-media-id]');
        if (!activeMedia) {
          return;
        }
        this.elements.viewer
          .querySelectorAll('[data-media-id]')
          .forEach(element => {
            element.classList.remove('is-active');
          });
        activeMedia?.classList?.add('is-active');

        if (prepend) {
          activeMedia.parentElement.firstChild !== activeMedia &&
            activeMedia.parentElement.prepend(activeMedia);

          if (this.elements.thumbnails) {
            const activeThumbnail = this.elements.thumbnails.querySelector(
              `[data-target="${mediaId}"]`
            );
            activeThumbnail.parentElement.firstChild !== activeThumbnail &&
              activeThumbnail.parentElement.prepend(activeThumbnail);
          }

          if (this.elements.viewer.slider) this.elements.viewer.resetPages();
        }

        this.preventStickyHeader();
        window.setTimeout(() => {
          if (!this.mql.matches || this.elements.thumbnails) {
            activeMedia.parentElement.scrollTo({
              left: activeMedia.offsetLeft,
            });
          }
          const activeMediaRect = activeMedia.getBoundingClientRect();
          // Don't scroll if the image is already in view
          if (activeMediaRect.top > -0.5) return;
          const top = activeMediaRect.top + window.scrollY;
          window.scrollTo({ top: top, behavior: 'smooth' });
        });
        this.playActiveMedia(activeMedia);

        if (!this.elements.thumbnails) return;
        const activeThumbnail = this.elements.thumbnails.querySelector(
          `[data-target="${mediaId}"]`
        );
        this.setActiveThumbnail(activeThumbnail);
        this.announceLiveRegion(
          activeMedia,
          activeThumbnail.dataset.mediaPosition
        );
      }

      setActiveThumbnail(thumbnail) {
        if (!this.elements.thumbnails || !thumbnail) return;

        this.elements.thumbnails
          .querySelectorAll('button')
          .forEach(element => element.removeAttribute('aria-current'));
        thumbnail.querySelector('button').setAttribute('aria-current', true);
        if (this.elements.thumbnails.isSlideVisible(thumbnail, 10)) return;

        this.elements.thumbnails.slider.scrollTo({
          left: thumbnail.offsetLeft,
        });
      }

      announceLiveRegion(activeItem, position) {
        const image = activeItem.querySelector(
          '.product__modal-opener--image img'
        );
        if (!image) return;
        image.onload = () => {
          this.elements.liveRegion.setAttribute('aria-hidden', false);
          this.elements.liveRegion.innerHTML =
            window.accessibilityStrings.imageAvailable.replace(
              '[index]',
              position
            );
          setTimeout(() => {
            this.elements.liveRegion.setAttribute('aria-hidden', true);
          }, 2000);
        };
        image.src = image.src;
      }

      playActiveMedia(activeItem) {
        window.pauseAllMedia();
        const deferredMedia = activeItem.querySelector('.deferred-media');
        if (deferredMedia) deferredMedia.loadContent(false);
      }

      preventStickyHeader() {
        this.stickyHeader =
          this.stickyHeader || document.querySelector('sticky-header');
        if (!this.stickyHeader) return;
        this.stickyHeader.dispatchEvent(new Event('preventHeaderReveal'));
      }

      removeListSemantic() {
        if (!this.elements.viewer.slider) return;
        this.elements.viewer.slider.setAttribute('role', 'presentation');
        this.elements.viewer.sliderItems.forEach(slide =>
          slide.setAttribute('role', 'presentation')
        );
      }

      _initImageZoom() {
        this.addEventListener('pointerdown', e => {
          if (e.button !== 0) return;
          if (
            e.target.closest(
              '[data-image-zoom-out], .product-media-gallery__nav-button, .swiper-slideshow__nav-button, .product-media-gallery__thumbnails'
            )
          ) {
            return;
          }

          const wrapper = e.target.closest('[data-image-zoom-wrapper]');
          if (!wrapper || wrapper.classList.contains(
            'product-media-gallery__zoom-inside--active'
          )) {
            return;
          }

          this._zoomPointerStart = {
            x: e.clientX,
            y: e.clientY,
            wrapper,
            pointerId: e.pointerId,
          };
        });

        this.addEventListener('pointerup', e => {
          if (
            e.target.closest(
              '[data-image-zoom-out], .product-media-gallery__nav-button, .swiper-slideshow__nav-button, .product-media-gallery__thumbnails'
            )
          ) {
            this._zoomPointerStart = null;
            return;
          }

          const start = this._zoomPointerStart;
          this._zoomPointerStart = null;
          if (!start || e.pointerId !== start.pointerId) return;

          const wrapper =
            e.target.closest('[data-image-zoom-wrapper]') || start.wrapper;
          if (!wrapper || wrapper !== start.wrapper) return;
          if (wrapper.classList.contains(
            'product-media-gallery__zoom-inside--active'
          )) {
            return;
          }

          const dx = Math.abs(e.clientX - start.x);
          const dy = Math.abs(e.clientY - start.y);
          if (dx > 8 || dy > 8) return;

          const zoomUrl = wrapper.getAttribute('data-zoom');
          if (!zoomUrl) return;
          e.preventDefault();
          e.stopPropagation();

          if (this.zoomBehavior === 'modal') {
            this._openZoomOverlay(zoomUrl);
          } else {
            this._openZoomInside(wrapper, zoomUrl, e);
          }
        });

        this.addEventListener('click', e => {
          const zoomOut = e.target.closest('[data-image-zoom-out]');
          if (zoomOut) {
            e.preventDefault();
            e.stopPropagation();
            const context = zoomOut.closest(
              '.product__media-item-wrapper, .swiper-slide'
            );
            const wrapper = context?.querySelector(
              '[data-image-zoom-wrapper].product-media-gallery__zoom-inside--active'
            );
            if (wrapper) this._closeZoomInside(wrapper);
          }
        });
      }

      _getProductMainSwiperEl() {
        return this.querySelector('.product-media-gallery__main');
      }

      async _setProductGalleryTouchEnabled(enabled) {
        const slideshow = this._getProductMainSwiperEl();
        if (!slideshow) return;

        const invoke = swiper => {
          if (!swiper) return;
          swiper.allowTouchMove = enabled;
          if (swiper.params) swiper.params.allowTouchMove = enabled;
        };

        if (typeof slideshow.getSwiper === 'function') {
          const swiper = slideshow.getSwiper();
          if (swiper) {
            invoke(swiper);
            return;
          }
        }

        if (slideshow.swiper) {
          invoke(slideshow.swiper);
        }
      }

      _ensureZoomStage(wrapper, img) {
        let stage = wrapper.querySelector('[data-image-zoom-stage]');
        if (stage) return stage;
        stage = document.createElement('div');
        stage.className = 'product-media-gallery__zoom-stage';
        stage.setAttribute('data-image-zoom-stage', '');
        wrapper.insertBefore(stage, img);
        stage.appendChild(img);
        return stage;
      }

      _removeZoomStage(wrapper) {
        const stage = wrapper.querySelector('[data-image-zoom-stage]');
        const img = wrapper.querySelector('[data-image-zoom]');
        if (!stage || !img) return;
        wrapper.insertBefore(img, stage);
        stage.remove();
      }

      _applyZoomAtPoint(panzoom, pointerEvent) {
        if (!panzoom) return;
        const scale = this._zoomInsideTargetScale;
        panzoom.zoom(1, { animate: false, force: true });

        if (pointerEvent && typeof panzoom.zoomToPoint === 'function') {
          panzoom.zoomToPoint(
            scale,
            {
              clientX: pointerEvent.clientX,
              clientY: pointerEvent.clientY,
            },
            { animate: false }
          );
          return;
        }

        panzoom.zoom(scale, { animate: false, force: true });
      }

      _bindInsidePanzoomEvents(wrapper) {
        this._zoomInsidePanzoomChange = event => {
          if (!this._zoomInsideReady) return;
          const scale = event?.detail?.scale;
          if (typeof scale !== 'number') return;
          if (scale <= 1.01) {
            this._closeZoomInside(wrapper);
          }
        };
        wrapper.addEventListener('panzoomchange', this._zoomInsidePanzoomChange);
      }

      _unbindInsidePanzoomEvents(wrapper) {
        if (this._zoomInsidePanzoomChange && wrapper) {
          wrapper.removeEventListener(
            'panzoomchange',
            this._zoomInsidePanzoomChange
          );
        }
        this._zoomInsidePanzoomChange = null;
      }

      _initInsidePanzoom(wrapper, img, pointerEvent) {
        if (typeof Panzoom === 'undefined' || !img) return false;

        try {
          this._ensureZoomStage(wrapper, img);
          this._zoomInsidePanzoom = Panzoom(img, {
            startScale: 1,
            maxScale: 4,
            minScale: 1,
            cursor: 'move',
            contain: 'outside',
            animate: false,
            touchAction: 'none',
            panOnlyWhenZoomed: true,
            disablePan: false,
            roundPixels: true,
          });
          this._zoomInsideWheel = e => {
            e.preventDefault();
            this._zoomInsidePanzoom.zoomWithWheel(e);
          };
          wrapper.addEventListener('wheel', this._zoomInsideWheel, {
            passive: false,
          });
          this._bindInsidePanzoomEvents(wrapper);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              this._applyZoomAtPoint(this._zoomInsidePanzoom, pointerEvent);
              this._zoomInsideReady = true;
            });
          });
          return true;
        } catch (err) {
          this._zoomInsidePanzoom = null;
          return false;
        }
      }

      _setZoomOutControlVisible(wrapper, visible) {
        const context =
          wrapper?.closest('.product__media-item-wrapper') || wrapper?.parentElement;
        const button = context?.querySelector('[data-image-zoom-out]');
        const mainSlideshow = this._getProductMainSwiperEl();
        if (button) {
          button.hidden = !visible;
          button.tabIndex = visible ? 0 : -1;
          button.setAttribute('aria-hidden', visible ? 'false' : 'true');
        }
        context?.classList.toggle('is-slide-zoomed', visible);
        mainSlideshow?.classList.toggle('is-image-zoomed', visible);
      }

      _bindZoomInsideDismiss(wrapper) {
        this._zoomInsideKeydown = e => {
          if (e.code === 'Escape') {
            this._closeZoomInside(wrapper);
            document.removeEventListener('keydown', this._zoomInsideKeydown);
          }
        };
        document.addEventListener('keydown', this._zoomInsideKeydown);
      }

      _openZoomInside(wrapper, zoomUrl, pointerEvent) {
        if (this._zoomInsideBusy) return;
        if (
          wrapper.classList.contains('product-media-gallery__zoom-inside--active')
        ) {
          return;
        }
        this._zoomInsideBusy = true;
        this._zoomInsideReady = false;

        wrapper.classList.add('product-media-gallery__zoom-inside--active');
        const img = wrapper.querySelector('[data-image-zoom]');
        this._zoomInsideWrapper = wrapper;
        this._setProductGalleryTouchEnabled(false);
        this._setZoomOutControlVisible(wrapper, true);

        const finishOpen = () => {
          const panzoomApplied = this._initInsidePanzoom(
            wrapper,
            img,
            pointerEvent
          );
          this._zoomInsideBusy = false;
          this._bindZoomInsideDismiss(wrapper);
          if (!panzoomApplied) {
            this._closeZoomInside(wrapper);
          }
        };

        const startOpen = () => requestAnimationFrame(finishOpen);

        if (img && zoomUrl && img.src !== zoomUrl) {
          wrapper.setAttribute('data-zoom-original-src', img.src || '');
          const onReady = () => {
            img.removeEventListener('load', onReady);
            startOpen();
          };
          img.addEventListener('load', onReady);
          img.src = zoomUrl;
          if (img.complete) {
            img.removeEventListener('load', onReady);
            startOpen();
          }
          return;
        }

        startOpen();
      }

      _closeZoomInside(wrapper) {
        if (!wrapper || wrapper.dataset.zoomClosing === 'true') return;
        wrapper.dataset.zoomClosing = 'true';
        this._zoomInsideReady = false;

        const img = wrapper.querySelector('[data-image-zoom]');
        this._zoomInsideBusy = false;
        this._setProductGalleryTouchEnabled(true);
        this._setZoomOutControlVisible(wrapper, false);
        this._unbindInsidePanzoomEvents(wrapper);

        if (this._zoomInsidePanzoom) {
          if (this._zoomInsideWheel) {
            wrapper.removeEventListener('wheel', this._zoomInsideWheel);
            this._zoomInsideWheel = null;
          }
          try {
            this._zoomInsidePanzoom.reset({ animate: false });
          } catch (error) {
            // ignore reset errors during teardown
          }
          this._zoomInsidePanzoom.resetStyle();
          this._zoomInsidePanzoom.destroy();
          this._zoomInsidePanzoom = null;
        }

        if (img) {
          img.style.removeProperty('transform');
          img.style.removeProperty('transform-origin');
          img.style.removeProperty('cursor');
          img.style.removeProperty('width');
          img.style.removeProperty('height');
        }

        this._removeZoomStage(wrapper);
        wrapper.classList.remove('product-media-gallery__zoom-inside--active');

        const originalSrc = wrapper.getAttribute('data-zoom-original-src');
        if (originalSrc && img) {
          img.src = originalSrc;
          wrapper.removeAttribute('data-zoom-original-src');
        }

        if (this._zoomInsideKeydown) {
          document.removeEventListener('keydown', this._zoomInsideKeydown);
          this._zoomInsideKeydown = null;
        }
        if (this._zoomInsideWrapper === wrapper) this._zoomInsideWrapper = null;
        delete wrapper.dataset.zoomClosing;
      }

      _closeAnyZoomInside() {
        const active = this.querySelector(
          '.product-media-gallery__zoom-inside--active'
        );
        if (active) this._closeZoomInside(active);
      }

      _openZoomOverlay(zoomUrl) {
        if (this._zoomOverlay) return;
        const overlay = document.createElement('div');
        overlay.className = 'product-media-gallery__zoom-overlay';
        overlay.setAttribute('aria-hidden', 'true');
        overlay.innerHTML = `
          <button type="button" class="product-media-gallery__zoom-close" aria-label="Close zoom"></button>
          <div class="product-media-gallery__zoom-backdrop"></div>
          <div class="product-media-gallery__zoom-image-wrap">
            <img class="product-media-gallery__zoom-image" src="${zoomUrl}" alt="" loading="eager">
          </div>
        `;
        const close = () => this._closeZoomOverlay();
        overlay
          .querySelector('.product-media-gallery__zoom-close')
          .addEventListener('click', close);
        overlay
          .querySelector('.product-media-gallery__zoom-backdrop')
          .addEventListener('click', close);
        const resetZoomIfClick = () => {
          const pz = this._zoomOverlayPanzoom;
          if (!pz) return;

          if (typeof pz.reset === 'function') {
            pz.reset();
            return;
          }

          if (typeof pz.setTransform === 'function') {
            pz.setTransform(0, 0, 1);
            return;
          }

          if (typeof pz.pan === 'function') {
            pz.pan(0, 0, { force: true });
          }
          if (typeof pz.zoom === 'function') {
            pz.zoom(1, { animate: true });
          }
        };
        const onKeydown = e => {
          if (e.code === 'Escape') {
            close();
            document.removeEventListener('keydown', onKeydown);
          }
        };
        document.addEventListener('keydown', onKeydown);
        this._zoomKeydown = onKeydown;
        this._zoomOverlay = overlay;
        this.appendChild(overlay);
        requestAnimationFrame(() => {
          overlay.classList.add('is-open');
          const wrap = overlay.querySelector(
            '.product-media-gallery__zoom-image-wrap'
          );
          const img = overlay.querySelector(
            '.product-media-gallery__zoom-image'
          );
          if (typeof Panzoom !== 'undefined' && wrap && img) {
            this._zoomOverlayPanzoom = Panzoom(img, {
              startScale: 1,
              maxScale: 5,
              minScale: 0.5,
              contain: 'outside',
              cursor: 'move',
            });
            wrap.addEventListener(
              'wheel',
              e => {
                e.preventDefault();
                this._zoomOverlayPanzoom.zoomWithWheel(e);
              },
              { passive: false }
            );

            // If the user clicks the zoomed image again, reset the zoom/pan.
            // Guard against drag gestures so panning doesn't immediately reset on mouseup.
            let pointerDown = null;
            const onPointerDown = e => {
              if (e.button !== 0) return;
              pointerDown = { x: e.clientX, y: e.clientY };
            };
            const onClick = e => {
              if (!pointerDown) return resetZoomIfClick();
              const dx = Math.abs(e.clientX - pointerDown.x);
              const dy = Math.abs(e.clientY - pointerDown.y);
              pointerDown = null;
              if (dx > 6 || dy > 6) return;
              resetZoomIfClick();
            };
            wrap.addEventListener('pointerdown', onPointerDown);
            wrap.addEventListener('click', onClick);
            this._zoomOverlayResetHandlers = { wrap, onPointerDown, onClick };
          }
        });
      }

      _closeZoomOverlay() {
        if (!this._zoomOverlay) return;
        if (this._zoomKeydown)
          document.removeEventListener('keydown', this._zoomKeydown);
        if (this._zoomOverlayResetHandlers) {
          const { wrap, onPointerDown, onClick } =
            this._zoomOverlayResetHandlers;
          wrap?.removeEventListener?.('pointerdown', onPointerDown);
          wrap?.removeEventListener?.('click', onClick);
          this._zoomOverlayResetHandlers = null;
        }
        if (this._zoomOverlayPanzoom) {
          this._zoomOverlayPanzoom.destroy();
          this._zoomOverlayPanzoom.resetStyle();
          this._zoomOverlayPanzoom = null;
        }
        this._zoomOverlay.classList.remove('is-open');
        const overlay = this._zoomOverlay;
        this._zoomOverlay = null;
        this._zoomKeydown = null;
        overlay.addEventListener('transitionend', () => overlay.remove(), {
          once: true,
        });
      }
    }
  );
}
