/* ==========================================================================
   qibla.js — the direction of the Kaaba.

   Part 1: the number. The bearing is the angle from true north, measured
   clockwise, of the shortest path from your position to the Kaaba. It is
   plain trigonometry on the sphere, so it works without any sensor.

   Part 2: the compass. If the device has a direction sensor we read the
   heading (which way the top of the phone points) and turn the dial so that
   its "north" mark always points at real north. The gold needle then points
   at the Kaaba. If there is no sensor we keep the number and the needle at
   north-up, which you can use with any ordinary compass.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var el = {};
  var lat = null, lng = null;
  var bearing = null;

  var heading = 0;           // which way the phone's top points (degrees)
  var haveHeading = false;
  var headingIsAbsolute = false;
  var listening = false;
  var gotAnyEvent = false;
  var checkTimer = null;

  function $(id) { return document.getElementById(id); }

  /* ---- the maths ------------------------------------------------------- */

  function toRad(deg) { return deg * Math.PI / 180; }

  /* Great-circle bearing from (lat, lng) to the Kaaba, in degrees 0..360. */
  function qiblaBearing(latDeg, lngDeg) {
    var p1 = toRad(latDeg);
    var p2 = toRad(cfg.KAABA.lat);
    var dLng = toRad(cfg.KAABA.lng - lngDeg);
    var y = Math.sin(dLng) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLng);
    var deg = Math.atan2(y, x) * 180 / Math.PI;
    return (deg + 360) % 360;
  }

  /* ---- drawing --------------------------------------------------------- */

  /* Draw the tick marks and the four letters once. */
  function buildDial() {
    var dial = $('dial');
    if (!dial || dial.childNodes.length) return;

    var svgNs = 'http://www.w3.org/2000/svg';
    var labels = { 0: 'ش', 90: 'ق', 180: 'ج', 270: 'غ' };   // شمال، شرق، جنوب، غرب

    for (var a = 0; a < 360; a += 5) {
      var major = a % 30 === 0;
      var outer = 94;
      var inner = major ? 82 : 88;
      var rad = toRad(a);
      var line = document.createElementNS(svgNs, 'line');
      line.setAttribute('x1', (100 + outer * Math.sin(rad)).toFixed(2));
      line.setAttribute('y1', (100 - outer * Math.cos(rad)).toFixed(2));
      line.setAttribute('x2', (100 + inner * Math.sin(rad)).toFixed(2));
      line.setAttribute('y2', (100 - inner * Math.cos(rad)).toFixed(2));
      line.setAttribute('class', major ? 'tick tick-major' : 'tick');
      dial.appendChild(line);

      if (labels[a]) {
        var text = document.createElementNS(svgNs, 'text');
        text.setAttribute('x', (100 + 68 * Math.sin(rad)).toFixed(2));
        text.setAttribute('y', (100 - 68 * Math.cos(rad)).toFixed(2));
        text.setAttribute('class', 'tick-label' + (a === 0 ? ' north' : ''));
        text.textContent = labels[a];
        dial.appendChild(text);
      }
    }
  }

  function draw() {
    var dial = $('dial');
    var needle = $('needle');
    if (!dial || !needle) return;

    // The dial turns against the phone so "north" stays on real north.
    dial.setAttribute('transform', 'rotate(' + (-heading).toFixed(1) + ' 100 100)');

    // The needle shows where the Kaaba is on the screen right now.
    if (bearing !== null) {
      var needleAngle = bearing - (haveHeading ? heading : 0);
      needle.setAttribute('transform', 'rotate(' + needleAngle.toFixed(1) + ' 100 100)');
    }
  }

  function paintText() {
    if (el.deg) {
      el.deg.textContent = bearing === null ? '—' : Math.round(bearing) + '°';
    }
    if (el.hint) {
      if (bearing === null) {
        el.hint.textContent = 'بانتظار تحديد الموقع لحساب الاتجاه.';
      } else if (haveHeading && headingIsAbsolute) {
        el.hint.textContent = 'أمسك الهاتف أفقيًا واتجه حتى يقف السهم الذهبي في الأعلى.';
      } else if (haveHeading) {
        el.hint.textContent = 'الاتجاه تقديري. حرّك الهاتف على شكل رقم 8 لمعايرته.';
      } else {
        el.hint.textContent = 'الاتجاه مقيس من الشمال باتجاه عقارب الساعة. استخدم أي بوصلة واضبطها على هذا الرقم.';
      }
    }
  }

  function setSensorState(text) {
    if (el.sensorState) el.sensorState.textContent = text;
  }

  /* ---- the direction sensor ------------------------------------------- */

  function onOrientation(event, isAbsoluteEvent) {
    var value = null;
    var absolute = !!isAbsoluteEvent || event.absolute === true;

    // iPhone sends its own compass value.
    if (typeof event.webkitCompassHeading === 'number' && !isNaN(event.webkitCompassHeading)) {
      value = event.webkitCompassHeading;
      absolute = true;
    } else if (typeof event.alpha === 'number' && !isNaN(event.alpha)) {
      value = 360 - event.alpha;   // alpha grows counter-clockwise
    }

    if (value === null) return;

    gotAnyEvent = true;
    headingIsAbsolute = absolute;

    // Smooth the jitter so the needle does not shake.
    var diff = ((value - heading + 540) % 360) - 180;
    heading = (heading + diff * 0.25 + 360) % 360;
    haveHeading = true;

    draw();
    paintText();

    if (headingIsAbsolute) {
      setSensorState('البوصلة تعمل. إذا انحرفت، حرّك الهاتف على شكل رقم 8.');
    } else {
      setSensorState('البوصلة تعمل بدون اتجاه مطلق، فقد تحتاج لمعايرة بتحريك الهاتف على شكل رقم 8.');
    }
  }

  function attach() {
    if (listening) return;
    listening = true;

    if ('ondeviceorientationabsolute' in window) {
      window.addEventListener('deviceorientationabsolute', function (e) { onOrientation(e, true); }, true);
    }
    window.addEventListener('deviceorientation', function (e) { onOrientation(e, false); }, true);

    // If nothing arrives in a second and a half, there is no usable sensor.
    if (checkTimer) clearTimeout(checkTimer);
    checkTimer = setTimeout(function () {
      if (!gotAnyEvent) {
        haveHeading = false;
        setSensorState('لا يوجد مستشعر اتجاه في هذا الجهاز. استخدم الرقم أعلاه مع بوصلة عادية.');
        if (el.compassBtn) el.compassBtn.hidden = true;
        draw();
        paintText();
      }
    }, 1500);
  }

  App.qibla = {

    init: function () {
      el.deg = $('qibla-deg');
      el.hint = $('qibla-hint');
      el.compassBtn = $('btn-compass');
      el.sensorState = $('qibla-sensor-state');

      buildDial();
      paintText();

      var needsPermission = typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function';

      if (needsPermission) {
        // iOS asks for permission, and only after a real tap.
        if (el.compassBtn) {
          el.compassBtn.hidden = false;
          el.compassBtn.addEventListener('click', function () {
            DeviceOrientationEvent.requestPermission().then(function (answer) {
              if (answer === 'granted') {
                el.compassBtn.hidden = true;
                attach();
              } else {
                setSensorState('لم يُسمح باستخدام البوصلة. يمكنك استخدام الرقم أعلاه.');
              }
            }).catch(function () {
              setSensorState('تعذّر تشغيل البوصلة. يمكنك استخدام الرقم أعلاه.');
            });
          });
        }
        setSensorState('اضغط "تشغيل البوصلة" لاستخدام مستشعر الاتجاه.');
      } else {
        attach();
        setSensorState('جارٍ تشغيل البوصلة…');
      }
    },

    /* Called by prayer.js whenever the coordinates are known or change. */
    setLocation: function (newLat, newLng) {
      if (typeof newLat !== 'number' || typeof newLng !== 'number') return;
      if (lat === newLat && lng === newLng) return;
      lat = newLat;
      lng = newLng;
      bearing = qiblaBearing(lat, lng);
      draw();
      paintText();
    },

    bearing: function () { return bearing; }
  };
})();
