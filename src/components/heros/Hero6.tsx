import { useEffect, useMemo, useState, useRef } from 'react';
import Modal from './Modal';
import ModalFeedbackForm from './ModalFeedbackForm';

import FilterRadioBtn from '@components/FilterRadioBtn';
import { publicAsset } from '@utils/publicAsset';
import { useBreakpoint } from '@hooks/useBreakpoint';
import useBarrierCatalogEffects from '@hooks/useBarrierCatalogEffects';
import useFilterSidebarPositioning from '@hooks/useFilterSidebarPositioning';
import useDisabledOptions from '@hooks/useDisabledOptions';
import { useZoomModal } from '@hooks/useZoomModal';
import { buildBarrierGallery } from '@hooks/useBarrierGallery';

import barriers from '@content/barriers.json';

import type {
  BoomOption,
  OpeningTimeFilterOption,
  OpeningTimeOption,
  TemperatureOption,
  RoadWidthOption,
} from '@shared-types/barrierFilters';

import emptySearchImage from '../../assets/img/empty-search.png';
import { ZoomModal, ZoomableImage } from './ZoomModal';
import { Button } from '@components/Button';
import PaginationDots from '@components/PaginationDots';

type FilterSectionOption<T extends string> = readonly [value: T, label: string];
type FilterSectionProps<T extends string> = {
  title: string;
  name: string;
  options: readonly FilterSectionOption<T>[];
  selected: T | null;
  onSelect: (value: T, checked: boolean) => void;
  disabledValues?: ReadonlySet<string>;
};

/** Путь к публичному каталогу превью изображений шлагбаумов. */
const previewPath = publicAsset('/img/barriers/');
/** URL основных изображений галерей, загружаемых из папок main. */
const barrierMainImages = import.meta.glob('../../assets/img/barriers/*/main/*.{webp,jpg,jpeg,png}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;
/** URL миниатюр галерей, загружаемых из папок thumb. */
const barrierThumbImages = import.meta.glob('../../assets/img/barriers/*/thumb/*.{webp,jpg,jpeg,png}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** Подписи и значения фильтра по минимальной температуре эксплуатации. */
const TemperaturesOptions: readonly FilterSectionOption<TemperatureOption>[] = [
  ['standard', 'До&nbsp;&minus;40 &deg;C'],
  ['low', 'До&nbsp;&minus;60 &deg;C'],
] as const;

/** Варианты фильтра по ширине проезда. */
const widthOptions: readonly FilterSectionOption<RoadWidthOption>[] = [
  ['3', '2,3&ndash;3 метра'],
  ['4', '3,1&ndash;4 метра'],
  ['6', '4,1&ndash;6 метров'],
] as const;

const getSelectedRoadWidthOption = (roadWidthLimit: number): RoadWidthOption | null =>
  roadWidthLimit === 0
    ? null
    : widthOptions.find(([value]) => roadWidthLimit <= Number(value))?.[0] ?? '6';

/** Подписи и значения фильтра по времени открытия шлагбаума. */
const openingTimeOptions: readonly FilterSectionOption<OpeningTimeFilterOption>[] = [
  ['lessThan1.5', 'меньше 1,5 секунды'],
  ['3-4', '3&ndash;4 секунды'],
  ['4-6', '4&ndash;6 секунд'],
] as const;

/** Подписи и значения фильтра по форме стрелы шлагбаума. */
const boomOptions: readonly FilterSectionOption<BoomOption>[] = [
  ['round', 'круглая'],
  ['square', 'прямоугольная'],
  ['folding', 'складная прямоугольная'],
] as const;

/**
 * Создает секцию фильтрации.
 * @param props FilterSectionProps<T>- свойства секции фильтрации
 * @return {JSX.Element} JSX-элемент секции фильтрации
 */
function FilterSection<T extends string>({
  title,
  name,
  options,
  selected,
  onSelect,
  disabledValues,
}: FilterSectionProps<T>): JSX.Element {
  return (
    <fieldset className="flex flex-col gap-5">
      <legend className="mb-4 text-md/6 font-manrope-semibold text-grey-1000">{title}</legend>
      {options.map(([value, label]) => {
        const disabled = disabledValues?.has(value) ?? false;
        return (
          <FilterRadioBtn
            key={value}
            checked={selected === value && !disabled}
            label={label}
            onChange={(checked) => onSelect(value, checked)}
            name={name}
            value={value}
            disabled={disabled}
          />
        );
      })}
    </fieldset>
  );
}

/**
 * Снимает выбранную опцию, если она стала недоступна.
 * @param selected - Текущее значение.
 * @param disabled - Множество отключённых значений (необязательно).
 * @returns `null`, если значение недоступно, иначе исходный `selected`.
 */
const clearDisabledValue = <T extends string>(selected: T | null, disabled?: ReadonlySet<string>): T | null =>
  selected !== null && disabled?.has(selected) ? null : selected;

/**
 * Возвращает длину стрелы, соответствующую выбранной ширине проезда.
 * Границы групп:
 *  - 0              → null (фильтр по ширине отключён, показываем все)
 *  - 0.1 … 3.0      → '3'   (дорога до 3 м — 3-метровая стрела)
 *  - 3.1 … 4.      → '4.3' (дорога 3,1–4,3 м — 4,3-метровая стрела)
 *  - 4.1 … 6.0      → '6.3' (дорога 4,4–6 м — 6,3-метровая стрела)
 * @param roadWidthLimit - верхняя граница выбранного диапазона ширины проезда
 * @return {string | null} требуемая длина стрелы или null, если фильтр не применён
 */
const getRequiredBoomLength = (roadWidthLimit: number): string | null => {
  if (roadWidthLimit === 0) return null;
  if (roadWidthLimit <= 3) return '3';
  if (roadWidthLimit <= 4) return '4.3';
  return '6.3';
};

/**
 * Проверяет, соответствует ли барьер выбранным фильтрам по температуре.
 * @param selected - выбранный фильтр по температуре
 * @param isLowTemp - признак низкой температуры
 * @return {boolean} true, если барьер соответствует фильтрам, иначе false
 */
const matchesTemperatureFilter = (selected: TemperatureOption | null, isLowTemp: boolean): boolean =>
  selected === null || (selected === 'low') === isLowTemp;

/**
 * Проверяет, соответствует ли барьер выбранным фильтрам по времени открытия.
 * @param selected - выбранный фильтр по времени открытия
 * @param isHighSpeed - признак высокой скорости
 * @param openingTime - время открытия
 * @return {boolean} true, если барьер соответствует фильтрам, иначе false
 */
const matchesOpeningTimeFilter = (
  selected: OpeningTimeFilterOption | null,
  isHighSpeed: boolean,
  openingTime: OpeningTimeOption,
): boolean => {
  if (selected === null) return true;
  if (selected === 'lessThan1.5') return isHighSpeed;
  if (isHighSpeed) return false;

  // В каталоге интервал 3–6 секунд относится к категории «3–4».
  if (selected === '3-4') return openingTime.from < 4;
  return openingTime.from >= 4;
};

/**
 * Проверяет, соответствует ли барьер складываемому шлагбауму.
 * @param selected - выбранный фильтр по типу стрелы
 * @param boomShape - форма шлагбаума
 * @param isBoomFoldable - возможность складывать шлагбаум
 * @return {boolean} true, если барьер соответствует фильтрам, иначе false
 */
const matchesBoomFilter = (selected: BoomOption | null, boomShape: string, isBoomFoldable: boolean): boolean => {
  if (selected === null) return true;
  if (selected === 'folding') return isBoomFoldable;
  if (selected === 'square') return boomShape === 'square' && !isBoomFoldable;
  return selected === boomShape;
};

/**
 * Компонент Hero6 отображает каталог моделей шлагбаумов с возможностью фильтрации.
 * @return {JSX.Element} JSX-элемент, представляющий каталог моделей шлагбаумов
 */
export default function Hero6(): JSX.Element {
  const screen = useBreakpoint();
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [roadWidthLimit, setRoadWidthLimit] = useState(0);
  const [temperature, setTemperature] = useState<TemperatureOption | null>(null);
  const [openingTime, setOpeningTime] = useState<OpeningTimeFilterOption | null>(null);
  const [boom, setBoom] = useState<BoomOption | null>(null);
  // получаем отключенные опции для фильтров на основе текущих выбранных значений
  const disabledOptions = useDisabledOptions({
    roadWidthLimit,
    temperatures: temperature,
    openingTimes: openingTime,
    booms: boom,
  });

  // следим за опциями и очищаем выбранные значения, если они стали недоступными
  useEffect(() => {
    setRoadWidthLimit((selectedRoadWidthLimit) => {
      const selectedOption = getSelectedRoadWidthOption(selectedRoadWidthLimit);
      if (!selectedOption) return selectedRoadWidthLimit;
      return disabledOptions.get('roadWidthLimit')?.has(selectedOption)
        ? 0
        : selectedRoadWidthLimit;
    });
    setTemperature((selected) => clearDisabledValue(selected, disabledOptions.get('temperatures')));
    setOpeningTime((selected) => clearDisabledValue(selected, disabledOptions.get('openingTimes')));
    setBoom((selected) => clearDisabledValue(selected, disabledOptions.get('booms')));
  }, [disabledOptions, setBoom, setOpeningTime, setRoadWidthLimit, setTemperature]);

  const galleryRef = useRef<HTMLDivElement>(null);
  const {
    sidebarRef: filtersSidebarRef,
    trackRef: filtersSidebarTrackRef,
  } = useFilterSidebarPositioning();

  useBarrierCatalogEffects({
    roadWidthLimit,
    temperatures: temperature,
    openingTimes: openingTime,
    booms: boom,
    galleryRef,
    setRoadWidthLimit,
    setTemperatures: setTemperature,
    setOpeningTimes: setOpeningTime,
    setBooms: setBoom,
    setIsFiltersOpen,
  });

  // Фильтрация
  const requiredBoomLength = getRequiredBoomLength(roadWidthLimit);
  const filteredBarriers = useMemo(
    () => barriers.filter(
      (barrier) =>
        (requiredBoomLength === null || barrier.boomLength === requiredBoomLength) &&
        matchesTemperatureFilter(temperature, barrier.isLowTemp) &&
        matchesOpeningTimeFilter(openingTime, barrier.isHighSpeed, barrier.openingTime) &&
        matchesBoomFilter(boom, barrier.boomShape, barrier.isBoomFoldable)
    ),
      [boom, openingTime, requiredBoomLength, temperature]
  );

  /**
   * Сброс фильтров
   * @return {void}
   */
  const resetFilters = (): void => {
    setRoadWidthLimit(0);
    setTemperature(null);
    setOpeningTime(null);
    setBoom(null);
  };

  /**
   * Количество примененных фильтров
   * @return {number} количество примененных фильтров
   */
  const appliedFiltersCount = (roadWidthLimit > 0 ? 1 : 0)
    + Number(temperature !== null)
    + Number(openingTime !== null)
    + Number(boom !== null);

  /**
   * Контент фильтров
   * @return {JSX.Element} JSX-элемент с контентом фильтров
   */
  const filtersContent = (groupSuffix: string): JSX.Element => (
    <>
      <div className="mt-4 space-y-5 sm:mt-0 xl:mt-4 lg:space-y-8 4xl:space-y-8">
        <FilterSection<RoadWidthOption>
          title="Ширина проезда"
          name={`roadWidthLimit-${groupSuffix}`}
          options={widthOptions}
          selected={getSelectedRoadWidthOption(roadWidthLimit)}
          onSelect={(value, checked) => setRoadWidthLimit(checked ? Number(value) : 0)}
          disabledValues={disabledOptions.get('roadWidthLimit')}
        />
        <FilterSection<TemperatureOption>
          title="Минимальная температура эксплуатации"
          name={`temperatures-${groupSuffix}`}
          options={TemperaturesOptions}
          selected={temperature}
          onSelect={(value, checked) => setTemperature(checked ? value : null)}
          disabledValues={disabledOptions.get('temperatures')}
        />
        <FilterSection<OpeningTimeFilterOption>
          title="Время открытия"
          name={`openingTimes-${groupSuffix}`}
          options={openingTimeOptions}
          selected={openingTime}
          onSelect={(value, checked) => setOpeningTime(checked ? value : null)}
          disabledValues={disabledOptions.get('openingTimes')}
        />
        <FilterSection<BoomOption>
          title="Тип стрелы"
          name={`booms-${groupSuffix}`}
          options={boomOptions}
          selected={boom}
          onSelect={(value, checked) => setBoom(checked ? value : null)}
          disabledValues={disabledOptions.get('booms')}
        />
      </div>
    </>
  );

  const {
    activeImage,
    isOpen,
    open: handleOpen,
    selectImage: handleSelectImage,
    close: handleClose,
    thumbnailsRef,
    thumbnailNavigation,
    updateThumbnailNavigation,
    scrollThumbnails,
  } = useZoomModal<(typeof barriers)[number]>();

  return (
    <section
      id="catalog"
      aria-label="Модели шлагбаумов"
      className="py-10 sm:p-[60px_0_80px] bg-grey-200"
    >
      <div className="container relative">
        <Modal
          triggerId="open-modal-sale-barrier"
          triggerClassName="hidden"
          title="Заказать шлагбаум"
        >
          <ModalFeedbackForm idPrefix="open-modal-sale-barrier" title="Оформить заказ" />
        </Modal>
        <ZoomModal
          isOpen={isOpen}
          onClose={handleClose}
          contentClassName="w-full max-w-[1600px] h-full xl:h-[900px] overflow-hidden bg-white md:rounded-2xl"
        >
          {activeImage && (
            <div className="flex flex-col items-center justify-between xl:flex-row h-full px-4 md:px-8 xl:px-[166px]">
              <div className="flex flex-col min-w-0 min-h-0 bg-white md:items-center xl:items-start">
                <ZoomableImage
                  src={activeImage.src}
                  alt={activeImage.barrier.fullName}
                  className="w-full bg-white border-gray-400 rounded-2xl mt-15 lg:mt-0"
                  imgClassName="max-w-full shrink-0 w-[800px] h-[250px] sm:h-[500px] p-8"
                  onSwipe={!screen.sm ? (direction) => {
                    const currentIndex = activeImage.images.findIndex(
                      (image) => image.src === activeImage.src,
                    );
                    const nextIndex = currentIndex + (direction === 'next' ? 1 : -1);
                    const nextImage = activeImage.images[nextIndex];

                    if (nextImage) handleSelectImage(nextImage.src);
                  } : undefined}
                />

                {activeImage.images.length > 1 && (
                  !screen.md ? (
                    <PaginationDots
                      className="relative z-10 py-3 shrink-0 md:pt-4"
                      count={activeImage.images.length}
                      activeIndex={activeImage.images.findIndex(
                        (image) => image.src === activeImage.src,
                      )}
                      onSelect={(index) => {
                        const image = activeImage.images[index];
                        if (image) handleSelectImage(image.src);
                      }}
                      ariaLabel="Выбор изображения"
                      getItemLabel={(index) => `Показать изображение ${index + 1}`}
                    />
                  ) : (
                    <div className="flex items-center gap-2 py-3 border-gray-400 shrink-0 md:pt-4 xl:pl-0 rounded-2xl">
                      {thumbnailNavigation.hasOverflow && (
                        <button
                          type="button"
                          aria-label="Прокрутить миниатюры влево"
                          disabled={!thumbnailNavigation.canScrollLeft}
                          onClick={() => scrollThumbnails(-1)}
                          className="flex items-center justify-center transition-colors rounded-full perco-icons size-8 shrink-0 bg-grey-300 text-grey-800 hover:bg-grey-400 disabled:opacity-40"
                        >
                          <span
                            className="perco-icon-arrow-left-small"
                            aria-hidden="true"
                          />
                        </button>
                      )}
                      <div
                        ref={thumbnailsRef}
                        onScroll={updateThumbnailNavigation}
                        className="relative flex min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden gap-x-4"
                      >
                        {activeImage.images.map((image, index) => (
                          <button
                            key={image.src}
                            type="button"
                            aria-label={`Показать изображение ${index + 1}`}
                            aria-pressed={activeImage.src === image.src}
                            onClick={() => handleSelectImage(image.src)}
                            className={`size-[76px] p-2 shrink-0 overflow-hidden rounded-lg border-2 bg-white transition-colors ${activeImage.src === image.src ? "border-black" : "border-transparent hover:border-grey-500"}`}
                          >
                            <img
                              src={image.thumb}
                              alt=""
                              className="object-contain w-full h-full"
                              loading="lazy"
                            />
                          </button>
                        ))}
                      </div>
                      {thumbnailNavigation.hasOverflow && (
                        <button
                          type="button"
                          aria-label="Прокрутить миниатюры вправо"
                          disabled={!thumbnailNavigation.canScrollRight}
                          onClick={() => scrollThumbnails(1)}
                          className="flex items-center justify-center transition-colors rounded-full perco-icons size-8 shrink-0 bg-grey-300 text-grey-800 hover:bg-grey-400 disabled:opacity-40"
                        >
                          <span
                            className="rotate-180 perco-icon-arrow-left-small"
                            aria-hidden="true"
                          />
                        </button>
                      )}
                    </div>
                  )
                )}
              </div>

              <aside className="overflow-y-auto pt-4 pb-10 md:pt-8 xl:pt-15 xl:pl-5 xl:max-h-full lg:max-w-[470px] bg-white text-left text-grey-1000 flex flex-col">
                <h3 className="mb-4 text-2xl text-black lg:mb-7 2xl:text-3xl/10 font-manrope-semibold">
                  {activeImage.barrier.fullName}
                </h3>
                <div className="flex items-center gap-3">
                  <div className="text-2xl/8 text-cta font-manrope-bold">
                    {activeImage.barrier.price}
                  </div>
                  <div className="text-grey-800 text-sm/normal">
                    Цена со склада
                    <br /> в Москве и СПб
                  </div>
                </div>
                <ul className="pl-0 mt-4 mb-8 space-y-2 md:mb-0 perco-icons lg:mt-7">
                  {activeImage.barrier.prodBenefits.map((benefit) => (
                    <li
                      key={benefit}
                      className="flex items-start gap-x-2 text-md/6"
                    >
                      <i
                        className="mt-1 perco-icon-check-tag text-cta"
                        aria-hidden="true"
                      />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  className='w-full lg:w-[232px] sm:mt-8 lg:mt-8'
                  type="button"
                  data-order-barrier={activeImage.barrier.fullName}
                  variant="primary"
                  onClick={handleClose}
                >
                  Заказать
                </Button>
              </aside>

            </div>
          )}
        </ZoomModal>

        <h2 className="mb-5 sm:mb-6 h2 xl:mb-8">Модели шлагбаумов</h2>
        <div className="flex items-center justify-between mb-4 perco-icons xl:hidden">
          <button
            type="button"
            onClick={() => setIsFiltersOpen(true)}
            className="flex items-center cursor-pointer gap-x-3 text-cta hover:text-cta/90"
          >
            {appliedFiltersCount > 0 ? (
              <span className="text-5xl">
                <i className="perco-icon-btn-filter-fill" />
              </span>
            ) : (
              <span className="text-5xl">
                <i className="perco-icon-btn-filter" />
              </span>
            )}
            <span className="text-md/5 font-manrope-semibold text-grey-1000 hover:text-cta/90">
              Фильтр ({appliedFiltersCount})
            </span>
          </button>
          {appliedFiltersCount > 0 && (
            <Button
              className='xl:mt-8'
              type="button"
              variant="button-link"
              onClick={resetFilters}
            >
              Сбросить все
            </Button>
          )}
        </div>
        <div
          className={`fixed perco-icons inset-0 z-10 bg-grey-1000/40 transition-opacity duration-300 xl:hidden ${isFiltersOpen ? "opacity-100" : "pointer-events-none opacity-0"}`}
          onClick={() => setIsFiltersOpen(false)}
          aria-hidden={!isFiltersOpen}
        />

        <aside
          className={`perco-icons fixed sm:absolute inset-0 top-0 sm:inset-auto sm:top-auto z-30 sm:z-10 flex max-h-[100dvh] w-full sm:max-w-[390px] flex-col sm:rounded-2xl bg-white p-[0_24px_12px] sm:pt-5 transition-all duration-300 ease-out md:px-6 xl:hidden ${isFiltersOpen ? "translate-x-0 opacity-100" : "-translate-x-full opacity-0"}`}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex items-center justify-between px-4 -mx-6 h-13 sm:h-fit shrink-0 sm:justify-end sm:p-0 sm:mx-0 bg-grey-200 sm:bg-white">
            <button
              type="button"
              aria-label="Закрыть фильтры"
              onClick={() => setIsFiltersOpen(false)}
              className="relative mt-1 ml-5 text-black cursor-pointer z-1 sm:ml-0 md:-mr-0 shrink-0"
            >
              <span className='sm:hidden text-grey-800 text-xl/6 hover:text-cta'><i className="rotate-90 perco-icon-link-arrow" /></span>
              <span className='hidden sm:block text-grey-800 text-2xl/6 hover:text-cta'><i className="perco-icon-close" /></span>
            </button>
            <h3 className='text-2xl/7 font-manrope-bold sm:hidden'>Фильтр</h3>
            <button
              type="button"
              aria-label="Сбросить фильтры"
              disabled={appliedFiltersCount === 0}
              onClick={resetFilters}
              className={`block-inline shrink-0 text-2xl/6 ${appliedFiltersCount === 0 ? 'cursor-default' : 'cursor-pointer'}`}
            >
              <span className={`mr-4 block-inline sm:hidden ${appliedFiltersCount === 0 ? 'text-grey-500' : 'text-cta'}`}><i className="perco-icon-mobile-no-filters-2" /></span>
            </button>
          </div>
          <div className="relative flex-1 min-h-0 overflow-y-auto sm:-mt-4">
            <div className="h-full pb-4 overflow-y-auto overscroll-y-contain sm:pb-6">{filtersContent('mobile')}</div>
            {appliedFiltersCount > 0 && (
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-5 pointer-events-none sm:h-4 bg-gradient-to-b from-transparent via-white/70 to-white"
              />
            )}
          </div>
          {appliedFiltersCount > 0 && (
            <Button
              className='mb-3'
              type="button"
              aria-label="Закрыть фильтры"
              variant="primary"
              onClick={() => setIsFiltersOpen(false)}
            >
              Посмотреть
            </Button>
          )}
          <Button
            className='hidden mb-4 xl:mt-8 sm:block'
            type="button"
            variant="primary-outline"
            disabled={appliedFiltersCount === 0}
            onClick={resetFilters}
          >
            Сбросить все фильтры
          </Button>
        </aside>

        <div className="grid items-start grid-cols-12 gap-3 sm:gap-5">
          <div
            ref={filtersSidebarTrackRef}
            className="self-stretch hidden col-span-4 2xl:col-span-3 xl:block"
          >
            <div ref={filtersSidebarRef} className="flex flex-col gap-2">
              <aside className="px-4 py-10 bg-white rounded-2xl xl:px-6 2xl:px-8">
                <h3 className="mb-6 text-xl/6 font-manrope-semibold text-grey-800">
                  Выберите условия эксплуатации
                </h3>
                <div>{filtersContent('desktop')}</div>
                <Button
                  className='w-full mt-5 xl:mt-8 sm:w-fit sm:block'
                  type="button"
                  variant="primary-outline"
                  disabled={appliedFiltersCount === 0}
                  onClick={resetFilters}
                >
                  Сбросить все фильтры
                </Button>
              </aside>
              <p className="px-8 py-2 text-md/6 text-grey-900">
                Все цены указаны со&nbsp;склада в&nbsp;Москве
                и&nbsp;Санкт-Петербурге
              </p>
            </div>
          </div>
          <div
            ref={galleryRef}
            style={{ overflowAnchor: "none" }}
            className="grid grid-cols-1 col-span-12 gap-3 sm:gap-4 3xl:gap-5 xl:col-span-8 2xl:col-span-9 sm:grid-cols-2 2xl:grid-cols-3"
          >
            {filteredBarriers.map((barrier) => {
              const folderName = barrier.imageNamePreview.replace(/-preview$/, "");
              const { images, initialImage } = buildBarrierGallery({
                folderName,
                mainImages: barrierMainImages,
                thumbImages: barrierThumbImages,
              });

              return (
                <article
                  key={barrier.fullName}
                  className="flex min-h-[260px] flex-col rounded-2xl bg-white border border-grey-400 transition-colors hover:border-cta cursor-pointer"
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpen(initialImage, barrier, images)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      handleOpen(initialImage, barrier, images);
                    }
                  }}
                >
                  <div className="flex items-center justify-center">
                    <img
                      className="max-h-[185px] sm:max-h-[132px] md:max-h-[162px] lg:max-h-[243px] xl:max-h-[198px] 2xl:max-h-[168px] 3xl:max-h-[180px] 4xl:max-h-[218px] w-full object-contain"
                      src={`${previewPath}${barrier.imageNamePreview.replace(/-preview$/, "")}/preview.webp`}
                      alt={barrier.fullName}
                      loading="lazy"
                    />
                  </div>
                  <div className="mt-auto p-[8px_8px_20px_28px] sm:pl-8 font-manrope-semibold">
                    <h5 className="text-xl/7 sm:text-md/6 md:text-lg/6 lg:text-xl/7 text-grey-1000 font-manrope-bold">
                      {barrier.baseModel}
                    </h5>
                    <p className="mt-1 text-md/5 text-grey-800">
                      {barrier.tag}
                    </p>
                    <p className="mt-3 3xl:mt-4 text-xl/7 text-cta">{barrier.price}</p>
                  </div>
                </article>
              );
            })}
            {filteredBarriers.length === 0 && (
              <div className="p-8 text-center bg-white lg:col-span-2 2xl:col-span-3 rounded-3xl text-lg/6 text-grey-800">
                <img
                  className="mx-auto mb-8 shrink-0"
                  src={emptySearchImage.src}
                  width="424"
                  height="307"
                  alt="не найдено"
                ></img>
                <p>
                  Ничего не&nbsp;найдено.
                  <br />
                  Уменьшите количество фильтров.
                </p>
              </div>
            )}
          </div>
          <p className="block col-span-12 pl-3 text-md/6 text-grey-900 xl:hidden">
            Все цены указаны со&nbsp;склада в&nbsp;Москве
            и&nbsp;Санкт-Петербурге
          </p>
        </div>
      </div>
    </section>
  );
}
