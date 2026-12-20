import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import DonutChart from '@/components/charts/DonutChart.vue';
import LineChart from '@/components/charts/LineChart.vue';

describe('DonutChart', () => {
  it('renders a thin-ring segment per non-zero item with total in the centre', () => {
    const wrapper = mount(DonutChart, {
      props: {
        title: '来源分布',
        items: [
          { label: '直接访问', value: 30 },
          { label: '搜索引擎', value: 10 },
          { label: '已停用', value: 0 },
        ],
        totalLabel: '点击',
      },
    });

    const segments = wrapper.findAll('.ak-donut-seg');
    expect(segments).toHaveLength(2);
    expect(wrapper.find('.ak-donut-track').exists()).toBe(true);
    expect(wrapper.find('.ak-donut-total').text()).toBe('40');
    expect(wrapper.find('.ak-donut-label').text()).toBe('点击');

    const legend = wrapper.findAll('.ak-donut-legend button');
    expect(legend).toHaveLength(2);
    expect(legend[0].text()).toContain('直接访问');
    expect(legend[0].find('.ak-donut-legend-pct').text()).toBe('75%');
    expect(legend[1].find('.ak-donut-legend-pct').text()).toBe('25%');
  });

  it('shows the empty state when there is nothing to plot', async () => {
    const wrapper = mount(DonutChart, {
      props: { title: '设备分布', items: [], emptyText: '暂无点击数据' },
    });

    expect(wrapper.find('.ak-chart-empty').text()).toBe('暂无点击数据');
    expect(wrapper.find('.ak-donut').exists()).toBe(false);

    await wrapper.setProps({ items: [{ label: '移动端', value: 0 }] });
    expect(wrapper.find('.ak-chart-empty').text()).toBe('暂无点击数据');
  });

  it('highlights a segment on hover and restores the total on leave', async () => {
    const wrapper = mount(DonutChart, {
      props: {
        title: '来源分布',
        items: [
          { label: '直接访问', value: 30 },
          { label: '搜索引擎', value: 10 },
        ],
      },
    });

    const segments = wrapper.findAll('.ak-donut-seg');
    await segments[1].trigger('mouseenter');

    expect(segments[1].classes()).toContain('is-active');
    expect(segments[0].classes()).toContain('is-dimmed');
    expect(wrapper.find('.ak-donut-total').text()).toBe('10');
    expect(wrapper.find('.ak-donut-label').text()).toContain('搜索引擎');

    await segments[1].trigger('mouseleave');
    expect(wrapper.find('.ak-donut-total').text()).toBe('40');
    expect(wrapper.find('.ak-donut-label').text()).toBe('总计');
    expect(wrapper.findAll('.ak-donut-seg.is-dimmed')).toHaveLength(0);
  });
});

describe('LineChart', () => {
  it('draws a polyline, grid and axis labels for the supplied points', () => {
    const wrapper = mount(LineChart, {
      props: {
        title: '近 7 天点击',
        points: [
          { label: '01-01', value: 5 },
          { label: '01-02', value: 12 },
          { label: '01-03', value: 8 },
        ],
        unit: '次',
      },
    });

    expect(wrapper.find('.ak-line-chart').exists()).toBe(true);
    const path = wrapper.find('.ak-line-path');
    expect(path.exists()).toBe(true);
    expect(path.attributes('points')).toBeTruthy();
    expect(wrapper.findAll('.ak-line-grid').length).toBeGreaterThan(1);
    expect(wrapper.find('.ak-chart-unit').text()).toContain('次');
    expect(wrapper.text()).toContain('01-01');
    expect(wrapper.find('.ak-line-tooltip').exists()).toBe(false);
  });

  it('shows the empty state without points', () => {
    const wrapper = mount(LineChart, {
      props: { title: '近 7 天点击', points: [], emptyText: '暂无趋势数据' },
    });

    expect(wrapper.find('.ak-chart-empty').text()).toBe('暂无趋势数据');
    expect(wrapper.find('.ak-line-svg-wrap').exists()).toBe(false);
  });

  it('reveals a tooltip with the value and label on hover', async () => {
    const wrapper = mount(LineChart, {
      props: {
        title: '近 7 天点击',
        points: [
          { label: '2026-01-01', value: 5 },
          { label: '2026-01-02', value: 42 },
        ],
        unit: '次',
      },
    });

    const hits = wrapper.findAll('.ak-line-hit');
    expect(hits).toHaveLength(2);

    await hits[1].trigger('mouseenter');

    const tooltip = wrapper.find('.ak-line-tooltip');
    expect(tooltip.exists()).toBe(true);
    expect(tooltip.find('.ak-line-tooltip-time').text()).toBe('2026-01-02');
    expect(tooltip.text()).toContain('42');
    expect(tooltip.text()).toContain('次');
    expect(wrapper.find('.ak-line-crosshair').exists()).toBe(true);

    await hits[1].trigger('mouseleave');
    expect(wrapper.find('.ak-line-tooltip').exists()).toBe(false);
  });
});
